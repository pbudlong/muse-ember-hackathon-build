export const plumeInstruction = [
  'Review the ordered webcam frames as a visual observer. Each F-number is a source sample, in chronological order. Judge only what the images show.',
  'Infer a possible geyser eruption from how a plume changes over time. Individual droplets need not be visible. Compare the same vent against fixed background landmarks before and after any change.',
  'An eruption-like transition requires a rapid, substantial rise from a local baseline, a newly dense vertically growing column fed near the same vent, and persistence or further growth across successive samples. If a mature burst is already present in the first frames, report already_active only when unmistakable. Gradual changes in drifting steam, a single puff, a camera pan/zoom/cut, or an occluded vent do not establish a transition. Reset the baseline after a camera move. Return uncertain if the view cannot resolve the event.',
  'For a transition give two exact printed labels: the earliest visible beginning in retrospect and the earliest frame at which you already had enough evidence using only that frame and earlier frames. Confirmation needs persistence; the second label may be later. For already_active give the first label where activity is unmistakable; leave onset null. For other verdicts both labels must be null.',
  'Also report the directly visible scene and the plume change independently, even if the event is uncertain. Describe specific landmarks, shape changes, and any camera motion briefly. Do not infer location from the name of a feed.',
].join(' ');

const choice = values => ({ type: 'string', enum: values });
const label = { type: ['string', 'null'] };
const properties = {
  verdict: choice(['eruption_like_transition', 'already_active', 'no_eruption_signal', 'uncertain']),
  onset_label: label,
  confirmed_label: label,
  scene: choice(['single_vent_in_view', 'wide_basin_multiple_vents', 'view_changes', 'obscured_or_other']),
  plume_change: choice(['sustained_expansion', 'mostly_steady_or_drifting', 'waning', 'mixed_or_unobservable']),
  evidence: { type: 'string' },
};
export const plumeSchema = { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) };
