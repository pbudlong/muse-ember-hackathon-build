const credits=[
  [/Dirección General de Tráfico/i,'Dirección General de Tráfico · Cámaras DGT DATEX2 v3.7','https://nap.dgt.es/es/dataset/camaras-dgt-datex2-v3-7'],
  [/Caltrans/i,'California Department of Transportation','https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm'],
  [/Fintraffic/i,'Fintraffic / Digitraffic · CC BY 4.0','https://www.digitraffic.fi/en/terms-of-service/'],
  [/London/i,'Powered by TfL Open Data','https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service'],
  [/Hong Kong/i,'Transport Department, HKSAR Government','https://data.gov.hk/en/terms-and-conditions'],
  [/Singapore/i,'Land Transport Authority · Singapore Open Data Licence','https://data.gov.sg/open-data-licence'],
  [/DriveBC|British Columbia/i,'Contains information licensed under the Open Government Licence – British Columbia','https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc'],
  [/Norway|vegvesen/i,'Contains data under NLOD 2.0 distributed by Statens vegvesen','https://data.norge.no/nlod/en/2.0'],
  [/Iceland|Vegagerðin|Vegagerdin/i,'Vegagerðin · Road webcams · CC BY 4.0','https://creativecommons.org/licenses/by/4.0/'],
  [/Québec|Quebec/i,'Gouvernement du Québec · Québec 511','https://www.quebec511.info/'],
  [/Yosemite Conservancy/i,'Webcam by Yosemite Conservancy','https://yosemite.org/'],
  [/Geological Survey|USGS/i,'U.S. Geological Survey','https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits'],
  [/National Park Service/i,'National Park Service and camera partners','https://www.nps.gov/subjects/watchingwildlife/webcams.htm'],
];
export function viewInfo(c){
  const credit=credits.find(([pattern])=>pattern.test(c.provider));
  return {id:c.id,name:c.name,location:c.location,provider:c.provider,zone:c.zone,credit:credit?.[1]||c.provider,
    creditUrl:credit?.[2]||c.liveUrl,liveUrl:c.liveUrl===c.source || c.provider==='Singapore LTA'?'/watch/'+encodeURIComponent(c.id):c.liveUrl,operatorUrl:c.liveUrl};
}
