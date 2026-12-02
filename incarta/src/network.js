const nps = 'https://www.nps.gov/';
const rainier = 'Mount Rainier';
const yellowstone = 'Yellowstone';
const entries = [
  ['paradise', 'Paradise Mountain', rainier, 'webcams-mora/mountain.jpg', '81B46307-1DD8-B71B-0B72918A4B2EB790'],
  ['tatoosh', 'Tatoosh Range', rainier, 'webcams-mora/tatoosh.jpg', '81B46402-1DD8-B71B-0B95C911C1395AAC'],
  ['longmire', 'Longmire', rainier, 'webcams-mora/longmire.jpg', '81B46445-1DD8-B71B-0BB0376A8482E275'],
  ['electric-peak', 'Electric Peak', yellowstone, 'webcams-yell/mammoth_electric.jpg', '81B468AB-1DD8-B71B-0BE84D8E8E0F1112'],
  ['west-entrance', 'West Entrance', yellowstone, 'webcams-yell/west_into.jpg', '81B468D6-1DD8-B71B-0B9C2E324EF5F9F8'],
  ['east-entrance', 'East Entrance', yellowstone, 'webcams-yell/east_out.jpg', '45FDA0AC-0A10-4ACA-A0C6-44F440575AE1'],
  ['mammoth', 'Mammoth Hot Springs', yellowstone, 'webcams-yell/mammoth_parade.jpg', '696F20E1-F421-B232-FE72D6D85B157422'],
  ['old-faithful', 'Old Faithful & Upper Geyser Basin', yellowstone, 'https://cdn.pixelcaster.com/public.pixelcaster.com/snapshots/yellowstone-old-faithful/latest_1920x.jpg', 'CE843A37-74A2-4408-9176-26A8DCC97294'],
];
export const cameras = entries.map(([id, name, park, source, page]) => ({
  id, name, park, source: new URL(source,nps).href, liveUrl: nps+'media/webcam/view.htm?id='+page,
  zone: park === rainier ? 'America/Los_Angeles' : 'America/Denver',
}));

const originalTags = [
  'mountain summit peaks snow glacier alpine slopes evergreen forest weather washington cascade',
  'mountain peaks summit road snow evergreen cascade pine alpine mountains washington',
  'road forest parking intersection trees weather snow washington',
  'mountain summit valley grassy hillside meadow wildlife bison snow montana',
  'road highway snow driving tracks traffic forest wyoming',
  'snow road entrance gate traffic pass mountains wyoming',
  'geothermal steam terraces hot springs travertine hillside geyser wyoming',
  'old faithful geyser thermal geothermal steam plume basin eruption wyoming',
];
export const featured = cameras.map((c,index)=>({
  ...c,area:c.park,region:index<3?'Washington':index===3?'Montana':'Wyoming',country:'United States',
  location:c.park+' National Park',provider:'National Park Service',tags:originalTags[index],featured:true,
}));

const yosemiteLandmarks=[
  ['half-dome','Half Dome','halfdome','granite cliff summit snow Yosemite Valley Ahwahnee Meadow rock face forest'],
  ['el-capitan','El Capitan','turtleback','granite cliff mountain Yosemite Valley Tunnel View pine forest clouds cliff face'],
  ['yosemite-falls','Yosemite Falls','yosfalls','waterfall falls stream flowing water upper Yosemite Fall granite cliffs'],
];
export const yosemite=yosemiteLandmarks.map(([id,name,slug,tags])=>({
  id:'yc-'+id,name,provider:'Yosemite Conservancy',area:'Yosemite National Park',region:'California',
  country:'United States',location:'Yosemite National Park, California',zone:'America/Los_Angeles',tags,
  source:'https://cdn.pixelcaster.com/public.pixelcaster.com/snapshots/yosemite-'+slug+'/latest_1920x.jpg',
  liveUrl:'https://yosemite.org/webcams/'+id+'/',
}));

// Landmark position in the operator's published description of the El Capitan camera.
export function visualQuestion(question) {
  const text=question.trim();
  const cue=' In the Yosemite Conservancy El Capitan view, El Capitan is the large granite wall on the left. Half Dome is in the distance. For a request to see El Capitan, verify the left wall is visibly identifiable. Return no match if fog conceals it.';
  return /\bel capitan\b/i.test(text) && !/\btexas\b/i.test(text) && text.length+cue.length<=450 ? text+cue : text;
}
