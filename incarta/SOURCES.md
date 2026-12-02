# Incarta camera sources

The catalog was compiled on December 2, 2026. The public directory contains camera views identified by operator, stable source, location, and searchable scene details. Images and their timestamps are fetched again for each visual search. A source’s HTTP publication timestamp is labeled separately from a camera-provided capture time.

| Operator | Views | Source |
| --- | ---: | --- |
| California Department of Transportation | 3,422 | [Caltrans CCTV directory](https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm) |
| Fintraffic | 2,227 | [Digitraffic road data](https://www.digitraffic.fi/en/road-traffic/) · [CC BY 4.0 terms](https://www.digitraffic.fi/en/terms-of-service/) |
| Dirección General de Tráfico | 1,982 | [Cámaras DGT DATEX2 v3.7](https://nap.dgt.es/es/dataset/camaras-dgt-datex2-v3-7) |
| DriveBC | 1,014 | [DriveBC](https://www.drivebc.ca/) · [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc) |
| Hong Kong Transport Department | 980 | [Traffic snapshot images, HKSAR Government](https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images) |
| U.S. Geological Survey | 948 | [USGS cameras](https://apps.usgs.gov/hivis/) |
| Statens vegvesen | 893 | [Norwegian road authority](https://www.vegvesen.no/en/fag/technology/open-data/a-selection-of-open-data/what-is-datex/publications/) · [NLOD 2.0](https://data.norge.no/nlod/en/2.0) |
| Transport for London | 779 | Powered by TfL Open Data · [TfL terms](https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service) |
| Vegagerðin | 499 | [Road webcams](https://www.vegagerdin.is/vegagerdin/gagnasafn/vefthjonustur/vefmyndavelar) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| National Park Service | 113 | [NPS webcams](https://www.nps.gov/media/webcam/) |
| Singapore Land Transport Authority | 8 | [Traffic images](https://data.gov.sg/collections/354/datasets/d_6cdb6b405b25aaaacbaf7689bcc6fae0/view) · [Singapore Open Data Licence](https://data.gov.sg/open-data-licence) |
| Yosemite Conservancy | 3 | Webcam by Yosemite Conservancy · [Half Dome](https://yosemite.org/webcams/half-dome/) · [El Capitan](https://yosemite.org/webcams/el-capitan/) · [Yosemite Falls](https://yosemite.org/webcams/yosemite-falls/) |

Yosemite Conservancy supplies three distinct full-resolution snapshot feeds through its public player. El Capitan’s operator feed is internally named turtleback. The NPS air-quality camera at Turtleback Dome is a separate view. Preserve the Conservancy logo and credit on its images. The app owner confirmed Incarta’s display and analysis permission. Other publishers should consult the [webcam usage agreement](https://www.jotform.com/form/201336316228044).

To check the routing locally, install the pinned dependencies, then run `node scripts/test-routing.mjs` and `node scripts/build.mjs` in the `incarta` directory. Provider importers under `scripts/importers` regenerate source metadata. `scripts/pack-catalog.py` produces the compressed catalog, and `src/network.js` supplies the individually curated views.
