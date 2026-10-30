const path = require('path');
const fs = require('fs').promises;
const { Logger } = require('../utils/logger');
const { AIVideoGenerator } = require('../utils/ai-video-generator');
const { SceneRepairService, scriptScenes } = require('../utils/scene-repair-service');

class ProductionManagementAgent {
  constructor(db, credentials) {
    this.db = db;
    this.credentials = credentials;
    this.logger = new Logger('ProductionManagement');
    this.pipeline = [];
    this.assets = new Map();
    this.aiVideoGenerator = new AIVideoGenerator(credentials, { db });
    this.sceneRepair = new SceneRepairService(db, this.aiVideoGenerator, { logger: this.logger });
  }

  async initialize() {
    this.logger.info('Initializing Production Management Agent...');
    await this.setupDirectories();
    await this.loadPipeline();
    return true;
  }

  async setupDirectories() {
    const dirs = [
      'data/production',
      'data/assets',
      'data/videos',
      'data/audio',
      'data/scripts',
      'temp/processing'
    ];

    for (const dir of dirs) {
      await fs.mkdir(path.join(__dirname, '..', dir), { recursive: true });
    }
  }

  async loadPipeline() {
    try {
      const pipeline = await this.db.getProductionPipeline();
      this.pipeline = pipeline || [];
    } catch (error) {
      this.logger.warn('No existing pipeline found, starting fresh');
    }
  }

  async resolveProductionRoute(contentData = {}) {
    const script = contentData.script || {};
    const strategy = contentData.strategy || script.metadata?.strategy || {};
    // An existing explicit route wins over the channel default, including legacy false flags.
    for (const source of [contentData, script, strategy]) {
      if (typeof source.manualFlowStage === 'boolean') return source.manualFlowStage;
      if (typeof source.productionRoute === 'string' && source.productionRoute.trim()) {
        return ['manual_google_flow', 'manual-google-flow'].includes(source.productionRoute);
      }
    }
    let format = contentData.visualPolicy?.format || script.visualPolicy?.format || strategy.visualPolicy?.format ||
      strategy.creativeContext?.editorialMetadata?.visualPolicy?.format || strategy.editorialMetadata?.visualPolicy?.format;
    if (!format) {
      const profile = await this.db.getChannelProfile?.();
      format = profile?.editorialMetadata?.visualPolicy?.format;
    }
    return format === 'original_stickman_animation';
  }

  async processContent(contentData) {
    try {
      this.logger.info('Processing content for production...');
      await this.setupDirectories();
      
      const { strategy, script, thumbnail, seo, jobId = null } = contentData;
      const manualFlowStage = await this.resolveProductionRoute(contentData);
      
      // Create production entry
      const productionId = contentData.id || this.generateProductionId();
      
      const productionData = {
        id: productionId,
        strategy,
        script,
        thumbnail,
        seo,
        status: 'processing',
        assets: {
          script: await this.processScript(script, { manualFlowStage }),
          thumbnail: await this.processThumbnail(thumbnail, script, { manualFlowStage }),
          audio: null, // Will be generated later
          video: null, // Will be generated later
          captions: null // Will be generated later
        },
        timeline: {
          created: new Date().toISOString(),
          scriptReady: new Date().toISOString(),
          thumbnailReady: new Date().toISOString(),
          audioGenerated: null,
          videoGenerated: null,
          captionsGenerated: null,
          readyForUpload: null
        },
        scheduledPublishTime: this.calculatePublishTime(strategy),
        priority: this.calculatePriority(strategy),
        estimatedDuration: script.duration,
        createdAt: new Date().toISOString()
      };
      productionData.jobId = jobId;
      productionData.manualFlowStage = manualFlowStage;
      productionData.authorizeNarrationCredits = contentData.authorizeNarrationCredits === true;
      productionData.preGeneratedAudioPath = contentData.audioPath || contentData.assets?.audio?.path || null;
      productionData.importedAudioMetadata = contentData.assets?.audio || null;
      if (manualFlowStage) {
        productionData.assets.productionRoute = 'manual_google_flow';
        productionData.assets.flowpilotRequired = false;
      }
      
      // Add to pipeline
      this.pipeline.push(productionData);
      
      // Save to database
      await this.db.saveProductionData(productionData);
      
      // Generate video content (or prepare manual Flow prompts without paid provider calls)
      await this.generateVideoContent(productionData);
      
      // Generate audio narration (or attach pre-generated local narration)
      await this.generateAudioNarration(productionData);
      
      // Generate captions
      await this.generateCaptions(productionData);

      // Persist a scene-addressable production manifest BEFORE final assembly so missing scene assets pause rendering.
      const scenes = await this.sceneRepair.initializeProduction(productionData, this.aiVideoGenerator.lastVideoResult || {});
      const missingArtworkCount = scenes.filter(scene => scene.status === 'missing_asset' || !scene.assetPath).length;
      const narrationUsable = await this.aiVideoGenerator.isUsableAudioFile(productionData.assets.audio?.path);

      if (productionData.manualFlowStage || missingArtworkCount > 0) {
        const reason = `BLOCKED_BY_MISSING_ASSET: ${missingArtworkCount || scenes.length} of ${scenes.length} scene(s) require original Google Flow artwork before final video rendering`;
        await this.simulateVideoAssembly(productionData, reason);
        productionData.status = (productionData.manualFlowStage || narrationUsable) ? 'awaiting_artwork' : 'simulated';
        this.logger.warn(`Content ${productionId} paused at pre-render manual Google Flow stage (${reason}).`);
      } else {
        // Final assembly when all scene visuals and narration are present
        await this.assembleVideo(productionData);
        const simulated = Boolean(productionData.assets.finalVideo?.simulated);
        if (simulated) {
          productionData.status = 'simulated';
          this.logger.warn(`Content ${productionId} produced PLACEHOLDER assets only — it will NOT be uploaded. Check your AI provider keys and FFmpeg installation.`);
        } else {
          productionData.status = 'ready';
          productionData.timeline.readyForUpload = new Date().toISOString();
        }
      }

      await this.db.updateProductionData(productionData);

      this.logger.info(`Content processing complete: ${productionId} (status: ${productionData.status})`);
      return productionData;
    } catch (error) {
      this.logger.error('Failed to process content:', error);
      throw error;
    }
  }

  generateProductionId() {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 15);
    const extra = Math.random().toString(36).substring(2, 15);
    return `prod_${timestamp}_${random}_${extra}`;
  }

  async processScript(script, { manualFlowStage = false } = {}) {
    const scriptPath = path.join(__dirname, '..', 'data', 'scripts', `${Date.now()}_script.json`);
    await fs.mkdir(path.dirname(scriptPath), { recursive: true });
    
    // Create formatted script for TTS
    const ttsScript = this.formatScriptForTTS(script, { preserveApprovedNarration: manualFlowStage });
    
    // Save script files
    await fs.writeFile(scriptPath, JSON.stringify(script, null, 2));
    await fs.writeFile(
      scriptPath.replace('.json', '_tts.txt'), 
      ttsScript
    );
    
    const mainSections = Array.isArray(script.mainContent)
      ? script.mainContent
      : (script.mainContent?.sections || []);
    return {
      originalPath: scriptPath,
      ttsPath: scriptPath.replace('.json', '_tts.txt'),
      duration: script.duration,
      sections: mainSections.length,
      narrationWarnings: manualFlowStage ? scriptScenes(script).flatMap(scene => scene.flowMetadata?.narrationWarnings || []) : []
    };
  }

  formatScriptForTTS(script, { preserveApprovedNarration = false } = {}) {
    if (preserveApprovedNarration) return scriptScenes(script).map(scene => scene.scriptText).join('\n\n');
    let ttsText = '';

    // Explicit story-beat scenes array
    if (Array.isArray(script.scenes) && script.scenes.length > 0) {
      for (const scene of script.scenes) {
        const line = String(scene.scriptText || scene.narration || '').trim();
        if (line && !line.startsWith('[')) {
          ttsText += `${line}\n\n`;
        }
      }
      return ttsText.trim() + '\n';
    }
    
    // Add hook
    const hookText = typeof script.hook === 'string' ? script.hook : script.hook?.text;
    if (hookText) {
      ttsText += `${hookText}\n\n`;
    }
    
    // Add introduction (excluding generic YouTube greetings and fake credibility claims)
    if (script.introduction) {
      const introLines = [
        script.introduction.greeting,
        script.introduction.topicIntro,
        script.introduction.valueProposition,
        script.introduction.overview,
        script.introduction.credibility
      ]
        .filter(line => typeof line === 'string' && line.trim())
        .filter(line => !/welcome back to the channel|working with hundreds of people|spent months researching this topic/i.test(line));
      if (introLines.length) {
        ttsText += `${introLines.join('\n')}\n\n`;
      }
    }
    
    // Add main content without spoken "Section N:" or "Number N:" headings
    const mainSections = Array.isArray(script.mainContent)
      ? script.mainContent
      : (script.mainContent?.sections || []);
    if (mainSections.length) {
      mainSections.forEach((section) => {
        if (Array.isArray(section.content)) {
          section.content.forEach(line => {
            if (typeof line === 'string' && !line.startsWith('[')) {
              ttsText += `${line}\n`;
            }
          });
        } else if (section.steps) {
          section.steps.forEach(step => {
            const cleanTitle = String(step.title || '').replace(/^Step\s+\d+:\s*/i, '');
            ttsText += `${cleanTitle}. ${step.description}\n`;
            if (step.tip) ttsText += `${step.tip}\n`;
          });
        } else if (section.items) {
          section.items.forEach(item => {
            ttsText += `${item.title}. ${item.description}\n`;
          });
        } else if (typeof section.content === 'string' && !section.content.startsWith('[')) {
          ttsText += `${section.content}\n`;
        }
        
        ttsText += '\n';
      });
    }
    
    // Add conclusion
    if (script.conclusion) {
      (script.conclusion.recap || []).forEach(line => {
        if (typeof line === 'string') {
          ttsText += `${line}\n`;
        }
      });
      if (script.conclusion.finalThought) {
        ttsText += `\n${script.conclusion.finalThought}\n\n`;
      }
    }
    
    // Add CTA
    if (script.callToAction) {
      const ctaLines = [
        script.callToAction.subscribe,
        script.callToAction.like,
        script.callToAction.comment
      ].filter(line => typeof line === 'string' && line.trim());
      if (ctaLines.length) {
        ttsText += `${ctaLines.join('\n')}\n`;
      }
    }
    
    return ttsText;
  }

  async processThumbnail(thumbnail = {}, script = {}, { manualFlowStage = false } = {}) {
    if (manualFlowStage) {
      const available = thumbnail.path && await fs.access(thumbnail.path).then(() => true).catch(() => false);
      return {
        ...thumbnail,
        path: available ? thumbnail.path : null,
        originalPath: available ? thumbnail.path : null,
        status: available ? 'ready' : 'awaiting_manual_image',
        generatedWith: 'manual-google-flow',
        simulated: false
      };
    }
    try {
      // Try to generate AI thumbnail first
      const thumbnailScript = thumbnail?.script || script || { title: thumbnail?.title || 'Untitled Video' };
      const aiThumbnail = await this.aiVideoGenerator.generateThumbnail(thumbnailScript, 'ethereal');

      // generateThumbnail returns a simulated placeholder instead of throwing when
      // no image provider works; the designer's real image beats that placeholder.
      if (!aiThumbnail.simulated) {
        return {
          path: aiThumbnail.path,
          originalPath: thumbnail.path,
          dimensions: aiThumbnail.dimensions,
          fileSize: aiThumbnail.fileSize,
          generatedWith: 'AI'
        };
      }
    } catch (error) {
      this.logger.error('AI thumbnail generation failed:', error);
    }

    // Fallback to original processing
    const productionThumbnailPath = path.join(
      __dirname, '..', 'data', 'assets',
      `thumbnail_${Date.now()}.jpg`
    );

    if (thumbnail.path && await fs.access(thumbnail.path).then(() => true).catch(() => false)) {
      const originalBuffer = await fs.readFile(thumbnail.path);
      await fs.mkdir(path.dirname(productionThumbnailPath), { recursive: true });
      await fs.writeFile(productionThumbnailPath, originalBuffer);
      return {
        path: productionThumbnailPath,
        originalPath: thumbnail.path,
        dimensions: thumbnail.dimensions || { width: 1792, height: 1024 },
        fileSize: thumbnail.fileSize || 0
      };
    }

    // Create placeholder
    await fs.mkdir(path.dirname(productionThumbnailPath), { recursive: true });
    await fs.writeFile(productionThumbnailPath + '.placeholder', 'Thumbnail placeholder');
    return {
      path: productionThumbnailPath + '.placeholder',
      originalPath: thumbnail.path,
      dimensions: thumbnail.dimensions || { width: 1792, height: 1024 },
      fileSize: 0,
      simulated: true
    };
  }

  calculatePublishTime(strategy = {}) {
    // Use strategy's recommended time or calculate optimal time
    if (strategy?.bestPublishTime) {
      return strategy.bestPublishTime;
    }
    
    // Default: next optimal publishing window
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    tomorrow.setHours(14, 0, 0, 0); // 2 PM default
    
    return tomorrow.toISOString();
  }

  calculatePriority(strategy = {}) {
    let priority = 50; // Base priority
    
    // Adjust based on estimated views
    if (strategy?.estimatedViews > 100000) priority += 30;
    else if (strategy?.estimatedViews > 50000) priority += 20;
    else if (strategy?.estimatedViews > 10000) priority += 10;
    
    // Adjust based on trend score
    if (strategy?.competitorAnalysis && strategy.competitorAnalysis.length > 0) {
      priority += 10;
    }
    
    // Time sensitivity
    const hoursUntilPublish = strategy?.bestPublishTime
      ? (new Date(strategy.bestPublishTime) - new Date()) / (1000 * 60 * 60)
      : 72;
    if (hoursUntilPublish < 24) priority += 20;
    else if (hoursUntilPublish < 48) priority += 10;
    
    return Math.min(100, priority);
  }

  async generateVideoContent(productionData) {
    this.logger.info('Generating AI video content...');
    
    try {
      const { script } = productionData;
      
      // Generate visual assets using DALL-E
      const visualPrompts = this.createVisualPromptsFromScript(script);
      const visualAssets = [];
      const profile = await this.db.getChannelProfile?.() || {};
      const visualStyle = profile.visual_style || 'ethereal';

      if (!productionData.manualFlowStage) {
        for (const prompt of visualPrompts) {
          const assets = await this.aiVideoGenerator.generateVisualAssets(prompt, visualStyle, 1);
          visualAssets.push(...assets);
        }
      }

      productionData.assets.video = {
        visualAssets: visualAssets,
        visualPrompts,
        duration: productionData.estimatedDuration,
        format: 'mp4',
        resolution: '1920x1080',
        fps: 30,
        generatedWith: productionData.manualFlowStage ? 'manual-google-flow' : 'AI'
      };
      
      productionData.timeline.videoGenerated = new Date().toISOString();
      
      return visualAssets;
    } catch (error) {
      this.logger.error('AI video content generation failed:', error);
      // Fallback to placeholder
      return await this.createVideoElements(productionData);
    }
  }

  async createVideoElements(productionData) {
    const { script } = productionData;
    const elements = [];
    
    // Title slide
    elements.push({
      type: 'title_slide',
      content: script.title,
      duration: 3,
      style: 'modern',
      animation: 'fade_in'
    });
    
    // Content sections
    if (script.mainContent && script.mainContent.sections) {
      script.mainContent.sections.forEach((section) => {
        // Section title
        elements.push({
          type: 'section_title',
          content: section.title,
          duration: 2,
          style: 'minimal',
          animation: 'slide_in'
        });
        
        // Content visuals
        if (section.type === 'list_items' && section.items) {
          section.items.forEach(item => {
            elements.push({
              type: 'list_item',
              content: {
                number: item.number,
                title: item.title,
                description: item.description
              },
              duration: 15,
              style: 'countdown',
              animation: 'zoom_in'
            });
          });
        } else if (section.type === 'solution_steps' && section.steps) {
          section.steps.forEach(step => {
            elements.push({
              type: 'step',
              content: {
                number: step.number,
                title: step.title,
                description: step.description
              },
              duration: 20,
              style: 'tutorial',
              animation: 'step_by_step'
            });
          });
        } else {
          // Generic content slide
          elements.push({
            type: 'content_slide',
            content: section.title,
            duration: section.duration || 30,
            style: 'informative',
            animation: 'fade_transition'
          });
        }
      });
    }
    
    // Conclusion slide
    elements.push({
      type: 'conclusion',
      content: 'Key Takeaways',
      duration: 5,
      style: 'summary',
      animation: 'reveal'
    });
    
    // Subscribe reminder
    elements.push({
      type: 'subscribe_reminder',
      content: 'Subscribe for More!',
      duration: 3,
      style: 'call_to_action',
      animation: 'bounce'
    });
    
    return elements;
  }

  async generateAudioNarration(productionData) {
    this.logger.info('Generating AI audio narration...');
    
    try {
      const audioPath = path.join(__dirname, '..', 'data', 'audio', `${productionData.id}_narration.mp3`);

      if (productionData.preGeneratedAudioPath && await this.aiVideoGenerator.isUsableAudioFile(productionData.preGeneratedAudioPath)) {
        if (path.resolve(productionData.preGeneratedAudioPath) !== path.resolve(audioPath)) {
          await fs.mkdir(path.dirname(audioPath), { recursive: true });
          await fs.copyFile(productionData.preGeneratedAudioPath, audioPath);
        }
        const imported = productionData.importedAudioMetadata || {};
        productionData.assets.audio = {
          ...imported,
          path: audioPath,
          duration: Number(imported.duration) > 0 ? Number(imported.duration) : productionData.estimatedDuration,
          format: imported.format || 'mp3',
          generatedWith: 'creator-imported',
          quality: 'high',
          status: 'ready',
          simulated: false,
          provider: imported.provider || 'creator-import',
          model: imported.model || null,
          externalTaskId: imported.externalTaskId || null,
          generatedAt: imported.generatedAt || new Date().toISOString(),
          cost: imported.cost || { billed: false },
          error: null,
          intentionalSilence: false
        };
        productionData.timeline.audioGenerated = new Date().toISOString();
        return audioPath;
      }

      if (productionData.manualFlowStage && productionData.authorizeNarrationCredits !== true) {
        productionData.assets.audio = {
          path: null,
          duration: productionData.estimatedDuration,
          timingBasis: 'estimated',
          status: 'awaiting_narration',
          simulated: false,
          provider: null,
          model: null,
          cost: { billed: false },
          error: 'Import creator narration or explicitly authorize configured TTS before generation.',
          intentionalSilence: false
        };
        return null;
      }
      
      // Read the TTS script
      const ttsText = await fs.readFile(productionData.assets.script.ttsPath, 'utf8');
      
      // Generate audio using AI TTS and retain the provider evidence returned by the generator.
      const generatedPath = await this.aiVideoGenerator.generateTTSAudio(ttsText, audioPath);
      const evidence = this.aiVideoGenerator.lastNarrationResult || {};
      const usable = await this.aiVideoGenerator.isUsableAudioFile(generatedPath);

      productionData.assets.audio = {
        path: generatedPath,
        duration: productionData.estimatedDuration,
        format: 'mp3',
        generatedWith: 'AI',
        quality: usable ? 'high' : null,
        status: usable ? 'ready' : 'unavailable',
        simulated: !usable,
        provider: evidence.provider || null,
        model: evidence.model || null,
        externalTaskId: evidence.externalTaskId || null,
        generatedAt: evidence.generatedAt || new Date().toISOString(),
        cost: evidence.cost || {},
        error: usable ? null : 'No live narration provider returned usable audio',
        intentionalSilence: false
      };

      if (usable) productionData.timeline.audioGenerated = new Date().toISOString();
      return generatedPath;
    } catch (error) {
      this.logger.error('AI audio generation failed:', error);
      return await this.simulateAudioGeneration(productionData, error);
    }
  }

  async generateCaptions(productionData) {
    this.logger.info('Generating captions...');
    
    const captionsPath = path.join(__dirname, '..', 'data', 'captions', `${productionData.id}_captions.srt`);
    
    // Generate SRT captions based on script timing
    const captions = await this.createSRTCaptions(productionData);
    
    await fs.mkdir(path.dirname(captionsPath), { recursive: true });
    await fs.writeFile(captionsPath, captions);
    
    productionData.assets.captions = {
      path: captionsPath,
      format: 'srt',
      language: 'en',
      autoGenerated: true
    };
    
    productionData.timeline.captionsGenerated = new Date().toISOString();
    
    return captionsPath;
  }

  async createSRTCaptions(productionData) {
    const { script } = productionData;
    let srt = '';
    let captionIndex = 1;
    let currentTime = 0;
    
    // Helper function to format time for SRT
    const formatSRTTime = (seconds) => {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const secs = Math.floor(seconds % 60);
      const ms = Math.floor((seconds % 1) * 1000);
      
      return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
    };
    
    // Process script sections for captions
    const processText = (text, startTime, duration) => {
      const words = text.split(' ');
      const wordsPerCaption = 8; // Optimal words per caption
      
      for (let i = 0; i < words.length; i += wordsPerCaption) {
        const captionWords = words.slice(i, i + wordsPerCaption);
        const captionDuration = (duration / Math.ceil(words.length / wordsPerCaption));
        const captionStartTime = startTime + (i / words.length) * duration;
        const captionEndTime = captionStartTime + captionDuration;
        
        srt += `${captionIndex}\n`;
        srt += `${formatSRTTime(captionStartTime)} --> ${formatSRTTime(captionEndTime)}\n`;
        srt += `${captionWords.join(' ')}\n\n`;
        
        captionIndex++;
      }
    };
    
    // Hook
    const hookText = typeof script.hook === 'string' ? script.hook : script.hook?.text;
    if (hookText) {
      processText(hookText, currentTime, 5);
      currentTime += 5;
    }
    
    // Introduction
    if (script.introduction) {
      const introText = [
        script.introduction.greeting,
        script.introduction.topicIntro,
        script.introduction.valueProposition,
        script.introduction.overview
      ].filter(Boolean).join(' ').trim();
      if (introText) {
        processText(introText, currentTime, 10);
        currentTime += 10;
      }
    }
    
    // Main content
    const mainSections = Array.isArray(script.mainContent)
      ? script.mainContent
      : (script.mainContent?.sections || []);
    if (mainSections.length) {
      mainSections.forEach(section => {
        let sectionText = '';
        
        if (Array.isArray(section.content)) {
          sectionText = section.content.filter(line => 
            typeof line === 'string' && !line.startsWith('[')
          ).join(' ');
        } else if (section.steps) {
          sectionText = section.steps.map(step => 
            `${step.title}. ${step.description}`
          ).join(' ');
        } else if (section.items) {
          sectionText = section.items.map(item => 
            `${item.title}. ${item.description}`
          ).join(' ');
        } else if (typeof section.content === 'string') {
          sectionText = section.content;
        }
        
        if (sectionText) {
          const secDuration = Number.isFinite(Number(section.duration))
            ? Number(section.duration)
            : (typeof section.duration === 'string' && parseFloat(section.duration) > 0 ? parseFloat(section.duration) : 60);
          processText(sectionText, currentTime, secDuration);
          currentTime += secDuration;
        }
      });
    }
    
    // Conclusion
    if (script.conclusion) {
      const conclusionText = [
        ...(Array.isArray(script.conclusion.recap) ? script.conclusion.recap : []),
        script.conclusion.summary,
        script.conclusion.finalThought
      ].filter(Boolean).join(' ').trim();
      if (conclusionText) {
        processText(conclusionText, currentTime, 15);
        currentTime += 15;
      }
    }
    
    return srt;
  }

  async assembleVideo(productionData) {
    this.logger.info('Assembling final AI-generated video...');
    
    try {
      const finalVideoPath = path.join(__dirname, '..', 'data', 'videos', `${productionData.id}_final.mp4`);
      const narrationReady = await this.aiVideoGenerator.isUsableAudioFile(productionData.assets.audio?.path);
      if (!narrationReady && productionData.assets.audio?.intentionalSilence !== true) {
        this.logger.warn('Final assembly is blocked until narration succeeds or the operator explicitly confirms an intentional silent video.');
        return await this.simulateVideoAssembly(productionData, 'Narration is missing');
      }

      // Use AI Video Generator to create the final video
      const producedPath = await this.aiVideoGenerator.generateVideo(
        productionData.script,
        productionData.assets.video.visualAssets || [],
        productionData.assets.audio.path,
        finalVideoPath,
        {
          jobId: productionData.jobId,
          productionId: productionData.id,
          estimatedDuration: productionData.estimatedDuration
        }
      );

      // The generator falls back to a placeholder .info file when it cannot render
      if (!producedPath || path.extname(producedPath).toLowerCase() !== '.mp4') {
        return await this.simulateVideoAssembly(productionData);
      }

      // Get file stats
      const stats = await fs.stat(finalVideoPath);
      
      productionData.assets.finalVideo = {
        path: finalVideoPath,
        fileSize: stats.size,
        duration: productionData.estimatedDuration,
        generatedWith: 'AI',
        resolution: '1920x1080',
        format: 'mp4',
        provider: this.aiVideoGenerator.lastVideoResult || { actualProvider: 'slideshow', model: 'local-ffmpeg' }
      };
      productionData.containsSyntheticMedia = Boolean(
        this.aiVideoGenerator.lastVideoResult?.actualProvider &&
        !['slideshow', 'simulation'].includes(this.aiVideoGenerator.lastVideoResult.actualProvider)
      );
      
      this.logger.info('AI video assembly complete');
      return finalVideoPath;
    } catch (error) {
      this.logger.error('AI video assembly failed:', error);
      // Fallback to simulation
      return await this.simulateVideoAssembly(productionData);
    }
  }

  async getPipelineStatus() {
    return this.pipeline.map(item => ({
      id: item.id,
      title: item.script?.title || 'Untitled',
      status: item.status,
      priority: item.priority,
      scheduledPublishTime: item.scheduledPublishTime,
      progress: this.calculateProgress(item)
    }));
  }

  calculateProgress(productionData) {
    const milestones = [
      'scriptReady',
      'thumbnailReady',
      'audioGenerated',
      'videoGenerated',
      'captionsGenerated',
      'readyForUpload'
    ];
    
    const completed = milestones.filter(milestone => 
      productionData.timeline[milestone] !== null
    ).length;
    
    return Math.round((completed / milestones.length) * 100);
  }

  async getNextReadyContent() {
    const ready = this.pipeline
      .filter(item => item.status === 'ready')
      .sort((a, b) => b.priority - a.priority);
    
    return ready[0] || null;
  }

  // Helper method to create beat-based visual prompts from script content (no hardcoded 3-5 image cap)
  createVisualPromptsFromScript(script = {}) {
    const beats = scriptScenes(script);
    const prompts = beats
      .map(beat => String(beat.flowMetadata?.flowPrompt || beat.prompt || `${beat.label}, clear visual storytelling`).trim())
      .filter(Boolean);

    if (prompts.length === 0 && script.title) {
      prompts.push(`${script.title}, clear visual storytelling`);
    }

    return prompts;
  }

  // Fallback simulation methods
  async simulateAudioGeneration(productionData, failure = null) {
    const audioPath = path.join(__dirname, '..', 'data', 'audio', `${productionData.id}_narration.mp3`);
    
    await fs.writeFile(audioPath + '.info', JSON.stringify({
      message: 'AI TTS audio would be generated here',
      timestamp: new Date().toISOString()
    }, null, 2));
    
    productionData.assets.audio = {
      path: audioPath + '.info',
      duration: productionData.estimatedDuration,
      format: 'mp3',
      status: 'unavailable',
      simulated: true,
      provider: this.aiVideoGenerator.lastNarrationResult?.provider || 'simulation',
      model: this.aiVideoGenerator.lastNarrationResult?.model || null,
      externalTaskId: this.aiVideoGenerator.lastNarrationResult?.externalTaskId || null,
      generatedAt: this.aiVideoGenerator.lastNarrationResult?.generatedAt || new Date().toISOString(),
      cost: this.aiVideoGenerator.lastNarrationResult?.cost || { billed: false },
      error: failure?.message || this.aiVideoGenerator.lastNarrationResult?.error || 'No live narration provider is configured',
      intentionalSilence: false
    };
    
    return audioPath + '.info';
  }

  async simulateVideoAssembly(productionData, reason = null) {
    const finalVideoPath = path.join(__dirname, '..', 'data', 'videos', `${productionData.id}_final.mp4`);
    
    const assemblyInstructions = {
      message: 'AI video would be assembled here',
      blockedReason: reason,
      assets: productionData.assets,
      timestamp: new Date().toISOString()
    };
    
    await fs.writeFile(
      finalVideoPath + '.assembly.json',
      JSON.stringify(assemblyInstructions, null, 2)
    );
    
    productionData.assets.finalVideo = {
      path: finalVideoPath + '.assembly.json',
      fileSize: 0,
      duration: productionData.estimatedDuration,
      simulated: true,
      blockedReason: reason
    };
    
    return finalVideoPath + '.assembly.json';
  }
}

module.exports = { ProductionManagementAgent };
