# YouTube Automation Agent

**An open-source, self-hosted AI platform for responsible YouTube content production and intelligent channel management.**

![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)
![Node.js](https://img.shields.io/badge/Node.js-18.17%2B-green.svg)
![Self Hosted](https://img.shields.io/badge/deployment-self--hosted-blue.svg)
![AI](https://img.shields.io/badge/AI-multi--provider-purple.svg)
![Open Source](https://img.shields.io/badge/Open-Source-orange.svg)

## Overview

YouTube Automation Agent brings topic research, editorial planning, scriptwriting, narration, visual generation, video rendering, publishing, and audience analytics into a unified AI-powered workflow.

The platform is designed to help independent creators, developers, educators, and small businesses reduce repetitive production work while retaining complete editorial control.

It runs on user-managed infrastructure, supports multiple AI providers, and requires human approval before publishing videos or applying proposed learning updates.

This repository is an independently maintained development initiative based on the original MIT-licensed YouTube Automation Agent by darkzOGx.

![Operator Dashboard](assets/screenshots/overview.png)

*Dashboard screenshots contain illustrative sample data, not verified adoption or performance statistics.*

## Mission and Vision

Our mission is to make advanced AI-powered content production accessible, affordable, transparent, and customizable.

Professional video production often requires multiple expensive tools, recurring subscriptions, specialized technical knowledge, and significant manual effort.

This project explores an open-source alternative that integrates these workflows into a single intelligent platform.

The long-term vision is to develop a reliable, human-supervised AI ecosystem that empowers creators without compromising originality, factual accuracy, privacy, or editorial independence.

## Why This Project Matters

- Reduces technical barriers to AI-powered content creation.
- Provides an alternative to expensive proprietary automation platforms.
- Supports independent creators and small businesses.
- Encourages responsible and transparent AI adoption.
- Promotes human-controlled autonomous workflows.
- Supports multiple AI providers instead of relying on a single ecosystem.
- Provides an extensible foundation for developers and researchers.
- Encourages open-source collaboration and experimentation.

## Key Capabilities

| Area | Functionality |
| --- | --- |
| Research | Topic discovery, competitor research and evidence-based editorial planning |
| Writing | Hooks, narratives, scripts, calls to action and metadata |
| Production | Narration, images, generated clips, local slideshows and MP4 rendering |
| Review | Fact review, media rights confirmation, scene repair and human approval |
| Publishing | Scheduling and uploading approved videos |
| Analytics | Performance evidence, audience retention and outcome tracking |
| Experiments | Controlled title and thumbnail variant testing |
| Engagement | Comment analysis, spam quarantine and approved reply drafts |
| Repurposing | Vertical Shorts drafts with captions using existing media |

## Core Features

### Autonomous Channel Operator

Configure channel objectives, target audiences, content pillars, publishing cadence, and operational limits.

The autonomous operator researches topics and competitors, proposes an editorial plan, and sends videos through production without bypassing human review requirements.

![Autonomous Operator](assets/screenshots/operator.png)

### Intelligent Content Research

- Topic discovery.
- Competitor research.
- Audience interest analysis.
- Evidence-based content planning.
- Source-linked creative decisions.
- Content repetition avoidance.
- Channel-specific editorial strategies.

### AI Script Generation

- Long-form video scripts.
- Short-form content scripts.
- Audience-focused storytelling.
- Hook and narrative development.
- Brand voice customization.
- Calls to action.
- Video metadata generation.

### Multimedia Production

- AI-generated narration.
- AI-generated images and visuals.
- AI video generation.
- Local slideshow rendering.
- FFmpeg-powered video processing.
- Real MP4 production.
- Scene-level editing and regeneration.
- Budget-controlled media generation.
- Resumable production workflows.

### Human-in-the-Loop Quality Control

Responsible automation is a fundamental principle of the platform.

- Script review.
- Factual verification.
- Media rights confirmation.
- Video quality checks.
- Metadata review.
- Scene regeneration.
- Human publishing approval.

Simulated or placeholder media cannot be approved for publication.

![Content Review](assets/screenshots/review.png)

### Evidence Desk

The Evidence Desk supports linking factual claims in video scripts to relevant sources before publication.

This workflow encourages transparent research, factual accuracy, and responsible AI-generated storytelling.

### Scene Repair Studio

Edit, reorder, lock, replace, or regenerate individual video scenes without rebuilding the entire creative workflow from scratch.

### SEO and Discoverability

- Video title generation.
- Description optimization.
- Keyword and tag generation.
- Search discoverability analysis.
- Advisory SEO checks.
- Controlled thumbnail and title experiments.

### Analytics and Intelligent Learning

The learning loop compares video performance with channel history and proposes improvements for human approval.

Supported workflows include:

- YouTube Analytics integration.
- Audience retention analysis.
- Scene-level performance insights.
- Views and watch-time tracking.
- Subscriber growth monitoring.
- Engagement analysis.
- Revenue tracking where available.
- 24-hour and 7-day performance evaluation.
- Evidence-based optimization recommendations.

Unavailable metrics are distinguished from zero values.

### Outcome and ROI Studio

Configure measurable channel objectives and production budgets.

Track available outcomes including views, watch hours, subscribers, engagement, and revenue.

### Controlled Growth Experiments

- Video title variant testing.
- Thumbnail variant testing.
- Performance comparison.
- Statistical evidence evaluation.
- Human-approved implementation of proposed improvements.

### Audience Engagement Studio

- YouTube comment synchronization.
- Audience feedback analysis.
- Frequently requested topic discovery.
- Spam quarantine.
- AI-generated reply drafts.
- Human-approved comment responses.

### Shorts Repurposing Studio

- Convert approved long-form videos into vertical Shorts drafts.
- Generate 9:16 video formats.
- Add burned-in captions.
- Reuse existing media assets.
- Reduce unnecessary generation costs.

## System Architecture

```mermaid
flowchart TD
    A[Channel Objectives] --> B[Research and Planning]
    B --> C[Script and Metadata]
    C --> D[Narration and Visuals]
    D --> E[MP4 Production]
    E --> F[Quality and Evidence Review]
    F --> G{Human Approval}
    G -->|Approved| H[Schedule and Publish]
    G -->|Needs Revision| C
    H --> I[Analytics and Audience Feedback]
    I --> J[Proposed Learning Updates]
    J --> K{Human Approval}
    K -->|Approved| B
```

## AI Provider Ecosystem

The modular provider architecture allows users to select AI services according to their requirements, budget, and availability.

### Text and Reasoning

| Provider | Support |
| --- | --- |
| OpenAI | Supported |
| Google Gemini | Supported |
| Anthropic Claude | Via OpenRouter |
| OpenRouter | Supported |
| DeepSeek | Supported |
| Kimi | Supported |
| MiMo | Supported |
| GLM | Supported |
| MiniMax | Supported |

### Voice and Narration

- ElevenLabs
- OpenAI
- Google Gemini

### Image Generation

- OpenAI
- Google Gemini

### Video Generation

- Seedance
- MiniMax H3
- Gemini Omni
- Kling
- Wan
- Local slideshow rendering

Provider access, pricing, and model availability depend on the selected service.

See the [AI Provider Guide](docs/providers.md) for configuration details.

## Technology Stack

| Technology | Purpose |
| --- | --- |
| Node.js | Backend application |
| JavaScript | Core application logic |
| FFmpeg | Video rendering and processing |
| Playwright | Browser-based rendering |
| YouTube Data API v3 | Channel integration |
| YouTube Analytics API | Performance analysis |
| OAuth 2.0 | Authentication |
| Multiple AI APIs | Intelligent content generation |
| GitHub Actions | Continuous integration |

## Getting Started

### Requirements

- Node.js 18.17 or newer.
- Git and npm.
- Google account.
- YouTube API credentials.
- At least one supported text-provider API key.

### Installation

Clone the repository:

```bash
git clone https://github.com/bilalsatti12/youtube.git
cd youtube
```

Install dependencies:

```bash
npm install
```

Install Chromium:

```bash
npx playwright install chromium
```

For Linux systems requiring additional dependencies:

```bash
npx playwright install --with-deps chromium
```

Run the interactive configuration walkthrough:

```bash
npm run walkthrough
```

Start the application:

```bash
npm start
```

Open the dashboard:

```text
http://localhost:3456
```

The interactive walkthrough helps configure AI providers, test credentials, and connect a YouTube channel.

FFmpeg is installed through the project's npm dependencies.

## YouTube API Configuration

1. Visit [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new Google Cloud project.
3. Enable YouTube Data API v3.
4. Enable YouTube Analytics API.
5. Configure the OAuth consent screen.
6. Create OAuth 2.0 Desktop Application credentials.
7. Download the credentials JSON file.
8. Save the file as:

```text
config/credentials.json
```

9. Add the channel owner's Google account as a test user if the application is in Testing mode.
10. Complete authorization through the interactive walkthrough.

Google may expire testing-mode authorization after seven days.

## Production Readiness

Before enabling autonomous production, run the verified readiness check from the dashboard.

The verification process checks:

- AI provider connectivity.
- YouTube account authorization.
- Text generation capabilities.
- Narration generation.
- Video rendering.
- MP4 decoding.

The readiness check does not upload a video.

Paid image and video probes require separate opt-in.

## Automation Schedule

| Task | Default Schedule |
| --- | --- |
| Content generation | Daily at 06:00 |
| Publishing queue | Every 15 minutes |
| Analytics collection | Daily at 09:00 |
| Content optimization | Daily at 22:00 |
| Comment synchronization | Every 4 hours |
| Growth experiment refresh | Every 4 hours |
| Strategy review | Sunday at 08:00 |

Schedules use the server's local time and do not override human approval requirements.

## Repository Structure

```text
youtube/
├── agents/
├── assets/
├── config/
├── dashboard/
├── database/
├── docs/
├── examples/
├── integrations/
├── mcp/
├── reports/
├── schedules/
├── scripts/
├── utils/
├── index.js
├── setup.js
├── walkthrough.js
├── modern-auth.js
├── oauth-server.js
├── test.js
├── package.json
├── .env.example
├── CONTRIBUTING.md
├── CHANGELOG.md
├── LICENSE
└── README.md
```

## Independent Development Focus

This repository provides an independent workspace for extending, customizing, and evaluating the upstream platform.

The repository includes documentation covering channel-specific research, creative direction, evidence-based storytelling, and development milestones.

### Research and Development Documentation

- [Mind Decode US Competitor Research](docs/mind-decode-us-competitor-research.md)
- [Mind Decode US Visual Bible](docs/mind-decode-us-visual-bible.md)
- [Mind Decode US Rebrand](docs/mind-decode-us-rebrand.md)
- [Inside the Pattern Milestone 1](docs/inside-the-pattern-milestone-1.md)
- [Inside the Pattern Milestone 1.5](docs/inside-the-pattern-milestone-1.5.md)

These documents describe research workflows, visual direction, source-linked story planning, and creative development.

Repository changes can be reviewed through the [GitHub Commit History](https://github.com/bilalsatti12/youtube/commits/).

The platform includes inherited upstream functionality. Individual authorship and contributions should be evaluated through the relevant commit history and development records.

## Project Reach and Ecosystem Impact

Professional content production remains inaccessible to many independent creators because of high software costs, fragmented workflows, and technical complexity.

YouTube Automation Agent addresses this challenge by combining research, AI generation, multimedia production, quality assurance, publishing, and analytics within a unified open-source environment.

### Intended Beneficiaries

- Independent content creators.
- Small businesses and startups.
- Educational content producers.
- Open-source developers.
- Digital marketing teams.
- AI researchers.
- Developers exploring autonomous agent architectures.
- Creators with limited financial resources.

The repository is currently in an early stage of public adoption. Download totals, external deployments, and downstream dependencies have not been independently verified.

Its intended long-term impact is to reduce production barriers, improve workflow transparency, and provide an accessible alternative to expensive proprietary automation platforms.

## Development Roadmap

The following items represent proposed development priorities rather than completed functionality or guaranteed delivery.

### Phase 1: Platform Reliability

- [ ] Improve installation and onboarding.
- [ ] Expand automated test coverage.
- [ ] Improve application diagnostics.
- [ ] Strengthen provider integrations.
- [ ] Optimize video rendering performance.
- [ ] Improve failure recovery.

### Phase 2: Advanced AI Intelligence

- [ ] Improve multi-agent collaboration.
- [ ] Expand autonomous research capabilities.
- [ ] Strengthen evidence-based reasoning.
- [ ] Improve audience understanding.
- [ ] Enhance content originality checks.
- [ ] Explore direct Anthropic Claude integration.
- [ ] Improve long-term learning capabilities.

### Phase 3: Content Quality and Optimization

- [ ] Improve thumbnail analysis.
- [ ] Enhance storytelling intelligence.
- [ ] Expand scene-level retention analysis.
- [ ] Improve content quality evaluation.
- [ ] Strengthen factual verification.
- [ ] Expand controlled growth experiments.

### Phase 4: Security and Scalability

- [ ] Conduct comprehensive security reviews.
- [ ] Improve credential management.
- [ ] Optimize resource consumption.
- [ ] Explore multi-channel management.
- [ ] Improve deployment flexibility.
- [ ] Expand monitoring and recovery systems.

### Phase 5: Open-Source Community Growth

- [ ] Improve contributor documentation.
- [ ] Publish reproducible production examples.
- [ ] Expand developer resources.
- [ ] Encourage community contributions.
- [ ] Establish transparent project milestones.
- [ ] Explore additional AI integrations.

## Privacy and Security

The platform is designed around self-hosted operation and user-controlled infrastructure.

- Users manage their own API credentials.
- Local application data remains under user-managed infrastructure.
- External AI providers receive information necessary to perform their configured services.
- Authentication uses OAuth 2.0.
- Publishing requires human approval.
- Users retain control over provider selection and production budgets.

API keys, authentication tokens, private channel data, and OAuth credentials must never be committed to a public repository.

## Responsible AI Principles

The project promotes responsible and transparent use of artificial intelligence.

Its design emphasizes:

- Human oversight.
- Factual accuracy.
- Creative originality.
- Media rights and copyright awareness.
- Transparent performance measurement.
- Responsible automation.
- User privacy.
- Platform policy compliance.
- Evidence-based decision-making.

The platform is intended for legitimate content creation, not spam, deceptive publishing, artificial engagement, or unauthorized content reproduction.

## Documentation

- [Feature Guide](docs/features.md)
- [AI Provider Configuration](docs/providers.md)
- [API Reference](docs/api.md)
- [Troubleshooting Guide](docs/troubleshooting.md)
- [Project Changelog](CHANGELOG.md)
- [Examples](examples/README.md)
- [Contributing Guidelines](CONTRIBUTING.md)

## Testing and Code Quality

Install project dependencies:

```bash
npm install
```

Run the automated test suite:

```bash
npm test
```

Run code quality checks:

```bash
npm run lint
```

Contributors are encouraged to verify their changes before submitting pull requests.

## Contributing

Open-source collaboration is welcome.

Contributions may include:

- Bug fixes.
- Feature suggestions.
- Documentation improvements.
- Automated tests.
- Security improvements.
- AI provider integrations.
- Performance optimization.
- Accessibility improvements.
- Reproducible examples.

### Contribution Workflow

1. Fork the repository.
2. Create a focused feature branch.
3. Implement your changes.
4. Run automated tests and lint checks.
5. Commit your changes.
6. Submit a pull request.

Please review [CONTRIBUTING.md](CONTRIBUTING.md) before contributing.

For improvements applicable to the original project, contributors are encouraged to consider submitting changes upstream as well.

## Project Status

This repository is an evolving open-source development initiative.

The existing platform provides a foundation for further research, experimentation, customization, and improvement in autonomous AI-powered content production.

Community feedback, testing, and contributions are encouraged.

## Maintainer and Acknowledgments

### Repository Maintainer

**Bilal Khurshid**

Independent developer exploring artificial intelligence, autonomous agents, software automation, and open-source development.

- GitHub: [bilalsatti12](https://github.com/bilalsatti12)
- Repository: [YouTube Automation Agent](https://github.com/bilalsatti12/youtube)

### Original Upstream Project

This repository is based on the original MIT-licensed YouTube Automation Agent developed by darkzOGx.

- Original Author: [darkzOGx](https://github.com/darkzOGx)
- Upstream Repository: [youtube-automation-agent](https://github.com/darkzOGx/youtube-automation-agent)

Full acknowledgment is given to the original author and upstream contributors for the foundation of this platform.

This repository does not claim original authorship of inherited code or upstream features. Original copyright and license notices are retained.

## License

This project is distributed under the MIT License.

See the [LICENSE](LICENSE) file for complete license terms and original copyright notices.

Additional model and API acknowledgments are available in the [Provider Guide](docs/providers.md#acknowledgments).

## Disclaimer

This software is intended for legitimate and responsible content creation.

Users are responsible for complying with applicable laws, copyright requirements, AI provider terms, YouTube Terms of Service, and YouTube Community Guidelines.

The platform does not guarantee views, revenue, subscriber growth, monetization approval, or viral performance.

## Support the Project

If you find this project useful, consider supporting its development by:

- Starring the repository.
- Reporting bugs.
- Suggesting improvements.
- Contributing code.
- Improving documentation.
- Sharing verified use cases.

---

**Building an accessible, responsible, and intelligent future for AI-powered content creation through open-source collaboration.**
