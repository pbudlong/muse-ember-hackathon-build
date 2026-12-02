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
