'use strict';

// Shared by the local dashboard and the offline shot planner.
function readStoryboard(data) {
  if (data?.format !== 'youtube-automation-agent-storyboard-demo' || data.schemaVersion !== 2) {
    throw new Error('Choose a version 2 JSON export from the live demo.');
  }
  if (!Array.isArray(data.shots) || !data.shots.length || data.shots.length > 500 ||
      (data.totalShots !== undefined && data.totalShots !== data.shots.length)) {
    throw new Error('Expected 1–500 shots matching the exported count.');
  }
  return data.shots.map((shot, index) => {
    const scene = index + 1;
    if (shot?.scene !== scene || typeof shot.text !== 'string' || !shot.text.trim() ||
        shot.text.includes('\0') || shot.text.length > 10000 || !Number.isFinite(shot.durationSec) ||
        shot.durationSec <= 0 || typeof shot.frameKind !== 'string' || !shot.frameKind.trim() ||
        shot.frameKind.includes('\0') || shot.frameKind.length > 100) {
      throw new Error('Check the order, narration, visual and duration of scene ' + scene + '.');
    }
    return { id: 'demo-' + scene, scriptText: shot.text.trim(),
      frameKind: shot.frameKind, estimatedSeconds: shot.durationSec };
  });
}

if (typeof module !== 'undefined') {
  module.exports = readStoryboard;
} else {
  const picker = document.querySelector('#storyboard-file');
  const status = document.querySelector('#storyboard-status');
  const output = document.querySelector('#storyboard-script');
  const list = document.querySelector('#storyboard-scenes');
  const copy = document.querySelector('#copy-narration');
  copy.addEventListener('click', async () => {
    const text = output.value;
    if (!text || copy.disabled) return;
    copy.disabled = true;
    picker.disabled = true;
    try {
      await window.navigator.clipboard.writeText(text);
      status.textContent = 'Narration copied. Timing is estimated.';
    } catch {
      output.focus();
      output.select();
      status.textContent = 'Clipboard unavailable. Narration selected. Press Ctrl+C or Command+C to copy.';
    } finally {
      picker.disabled = false;
      copy.disabled = false;
    }
  });
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.disabled = true;
    copy.disabled = true;
    try {
      if (file.size > 1048576) throw new Error('Choose a JSON file up to 1 MiB.');
      const scenes = readStoryboard(JSON.parse(await file.text()));
      const rows = scenes.map(scene => {
        const row = document.createElement('li');
        row.textContent = scene.frameKind + ' · ~' + scene.estimatedSeconds + 's — ' + scene.scriptText;
        return row;
      });
      list.replaceChildren(...rows);
      output.value = scenes.map(scene => scene.scriptText).join('\n\n');
      output.hidden = false;
      copy.hidden = false;
      status.textContent = scenes.length + ' scenes imported. Estimated timing only. Copy the narration below before leaving.';
    } catch (error) {
      status.textContent = 'Import failed. ' + (error instanceof SyntaxError ? 'Invalid JSON.' : error.message) +
        (output.hidden ? '' : ' Previous storyboard retained.');
    } finally {
      copy.disabled = false;
      picker.value = '';
      picker.disabled = false;
    }
  });
}
