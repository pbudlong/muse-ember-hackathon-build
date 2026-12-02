const instruction = [
  'Compare the supplied public webcam frames for the viewer’s request. The labeled images are from distinct cameras.',
  'Use only visible evidence. Compare target size, framing, obstruction, contrast, and the detail needed to answer the specific question.',
  'Choose the clearest usable view even if other cameras show the same target. If no frame visibly satisfies the request, return null.',
  'Name the strongest visible feature that separates the winner from the nearest alternative. Do not infer location, freshness, event onset, road safety, or the existence of an animal from context.',
].join(' ');

export function cameraComparison(bytes, Problem, live = false) {
  let data;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Problem(400, 'Invalid camera comparison JSON.'); }
  const { question, frames } = data ?? {};
  if (typeof question !== 'string' || !question.trim() || question.length > 450 ||
      !Array.isArray(frames) || frames.length < (live ? 1 : 2) || frames.length > 8) {
    throw new Problem(422, 'Provide a question and two to eight camera frames.');
  }
  const liveInstruction = live
    ? ' Use the supplied camera names to respect any requested place. The place name alone cannot establish that the subject is visible. In the explanation, identify the selected camera by name, never by letter. Explain only what the still actually shows, in one or two short sentences.'
    : '';
  const content = [{ type: 'input_text', text: instruction + liveInstruction + '\nViewer request: ' + question }];
  const labels = [];
  for (const frame of frames) {
    if (!frame || typeof frame.id !== 'string' || !/^[A-H]$/.test(frame.id) || labels.includes(frame.id) ||
        typeof frame.jpeg !== 'string' || frame.jpeg.length > (live ? 4200000 : 1500000) || !frame.jpeg.startsWith('/9j/') ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(frame.jpeg)) {
      throw new Problem(422, 'Each camera needs a unique A–H label and a JPEG image.');
    }
    if (live && (typeof frame.name !== 'string' || !frame.name.trim() || frame.name.length > 120)) {
      throw new Problem(422, 'A camera name is required.');
    }
    labels.push(frame.id);
    content.push({ type: 'input_text', text: 'Camera ' + frame.id + (live ? ' — ' + frame.name : '') }, { type: 'input_image', image_url: 'data:image/jpeg;base64,' + frame.jpeg });
  }
  const selection = { type: ['string', 'null'], enum: [...labels, null] };
  const schema = { type: 'object', additionalProperties: false,
    properties: { selected: selection, runner_up: selection, evidence: { type: 'string' } },
    required: ['selected', 'runner_up', 'evidence'] };
  return { content, schema };
}
