import {FlatwhiteHomeCard} from './home';
import {FlatwhiteCarCard} from './car';
import {FlatwhiteCameraCard} from './camera';
import {FlatwhiteVacuumCard} from './vacuum';
import {FlatwhiteTvCard} from './tv';
import {FlatwhiteDishwasherCard} from './dishwasher';
import {FlatwhiteWeatherCard} from './weather';
import {FlatwhiteNetworkCard} from './network';
// The home card creates these with `new`, so every element must be defined before any home card builds.
const cards:[string,CustomElementConstructor,string,string][]=[
  ['flatwhite-car-card',FlatwhiteCarCard,'EV (MG Windsor)','Battery, range, charging, lock and tyre pressures for an EV, from plain entities.'],
  ['flatwhite-camera-card',FlatwhiteCameraCard,'Cameras','Snapshot tiles with motion badges; tap for the live view.'],
  ['flatwhite-vacuum-card',FlatwhiteVacuumCard,'Robot vacuum','Live map, rooms, start / pause / dock and cleaning mode for Dreame and Mova vacuums.'],
  ['flatwhite-tv-card',FlatwhiteTvCard,'TV','Your TV showing a daily illustration, with power, volume, apps and sources.'],
  ['flatwhite-dishwasher-card',FlatwhiteDishwasherCard,'Dishwasher','Progress, finish time, programs, options, start and stop for Home Connect dishwashers.'],
  ['flatwhite-network-card',FlatwhiteNetworkCard,'Network','Internet status, speed test and Tailscale devices.'],
  ['flatwhite-weather-card',FlatwhiteWeatherCard,'Weather','Now, the next hours, the week, and air quality.'],
  ['flatwhite-home-card',FlatwhiteHomeCard,'Flatwhite Home','A personal Home Assistant dashboard with rooms, lights, listening, car and cameras.'],
];
const registry=(window as any).customCards||((window as any).customCards=[]);
for(const [tag,ctor,name,description] of cards){
  if(!customElements.get(tag))customElements.define(tag,ctor);
  if(!registry.some((c:any)=>c.type===tag))registry.push({type:tag,name,description,preview:false});
}
