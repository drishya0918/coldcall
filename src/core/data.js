'use strict';
// Areas the NGO works in, and SAMPLE shelters for the demo (demo: true). Real shelters are added
// by the NGO from the dashboard. Coordinates are area centres, used for the forecast and distances.

const AREAS = [
  { id: 'kashmere-gate', name: 'Kashmere Gate', nameHi: 'कश्मीरी गेट', lat: 28.6675, lon: 77.2280 },
  { id: 'chandni-chowk', name: 'Chandni Chowk', nameHi: 'चांदनी चौक', lat: 28.6506, lon: 77.2303 },
  { id: 'nizamuddin', name: 'Nizamuddin', nameHi: 'निज़ामुद्दीन', lat: 28.5893, lon: 77.2507 },
  { id: 'anand-vihar', name: 'Anand Vihar', nameHi: 'आनंद विहार', lat: 28.6469, lon: 77.3159 },
  { id: 'azadpur', name: 'Azadpur Mandi', nameHi: 'आज़ादपुर मंडी', lat: 28.7074, lon: 77.1752 },
  { id: 'okhla', name: 'Okhla', nameHi: 'ओखला', lat: 28.5355, lon: 77.2732 },
  { id: 'connaught-place', name: 'Connaught Place', nameHi: 'कनॉट प्लेस', lat: 28.6315, lon: 77.2167 },
  { id: 'lucknow-charbagh', name: 'Lucknow · Charbagh', nameHi: 'लखनऊ चारबाग', lat: 26.8318, lon: 80.9220 },
  { id: 'gorakhpur', name: 'Gorakhpur', nameHi: 'गोरखपुर', lat: 26.7606, lon: 83.3732 },
  { id: 'shimla', name: 'Shimla', nameHi: 'शिमला', lat: 31.1048, lon: 77.1734 },
  { id: 'srinagar-lal-chowk', name: 'Srinagar · Lal Chowk', nameHi: 'श्रीनगर लाल चौक', lat: 34.0702, lon: 74.8106 },
];

const SAMPLE_SHELTERS = [
  { id: 's_00000001', name: 'Kashmere Gate Rain Basera', nameHi: 'कश्मीरी गेट रैन बसेरा', areaId: 'kashmere-gate', lat: 28.6640, lon: 77.2310, capacity: 60, bedsFree: 12 },
  { id: 's_00000002', name: 'Jama Masjid Rain Basera', nameHi: 'जामा मस्जिद रैन बसेरा', areaId: 'chandni-chowk', lat: 28.6507, lon: 77.2334, capacity: 40, bedsFree: 0 },
  { id: 's_00000003', name: 'Nizamuddin Rain Basera', nameHi: 'निज़ामुद्दीन रैन बसेरा', areaId: 'nizamuddin', lat: 28.5880, lon: 77.2480, capacity: 80, bedsFree: 25 },
  { id: 's_00000004', name: 'Sarai Kale Khan Rain Basera', nameHi: 'सराय काले ख़ां रैन बसेरा', areaId: 'nizamuddin', lat: 28.5890, lon: 77.2580, capacity: 50, bedsFree: 6 },
  { id: 's_00000005', name: 'Azadpur Rain Basera', nameHi: 'आज़ादपुर रैन बसेरा', areaId: 'azadpur', lat: 28.7100, lon: 77.1800, capacity: 40, bedsFree: 9 },
  { id: 's_00000006', name: 'Charbagh Rain Basera', nameHi: 'चारबाग रैन बसेरा', areaId: 'lucknow-charbagh', lat: 26.8330, lon: 80.9200, capacity: 50, bedsFree: 14 },
  { id: 's_00000007', name: 'Gorakhpur Station Rain Basera', nameHi: 'गोरखपुर स्टेशन रैन बसेरा', areaId: 'gorakhpur', lat: 26.7593, lon: 83.3800, capacity: 40, bedsFree: 3 },
  { id: 's_00000008', name: 'Shimla ISBT Rain Basera', nameHi: 'शिमला बस अड्डा रैन बसेरा', areaId: 'shimla', lat: 31.0905, lon: 77.1497, capacity: 30, bedsFree: 7 },
  { id: 's_00000009', name: 'Lal Chowk Night Shelter', nameHi: 'लाल चौक रैन बसेरा', areaId: 'srinagar-lal-chowk', lat: 34.0715, lon: 74.8090, capacity: 30, bedsFree: 4 },
];

const OCCUPATIONS = ['rickshaw', 'guard', 'vendor', 'construction', 'other'];

module.exports = { AREAS, SAMPLE_SHELTERS, OCCUPATIONS };
