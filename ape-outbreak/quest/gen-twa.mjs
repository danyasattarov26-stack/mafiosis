import core from '@bubblewrap/core';
const ICONS = process.env.ICONS || 'http://localhost:5211';
const {TwaManifest, TwaGenerator, ConsoleLog} = core;
const w = {name:'Ape Outbreak', short_name:'Ape Outbreak', start_url:'/?app=quest', display:'fullscreen',
  background_color:'#0b0f14', theme_color:'#0b0f14',
  icons:[{src:ICONS+'/icons/icon-512.png',sizes:'512x512',type:'image/png'},
         {src:ICONS+'/icons/icon-512-maskable.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]};
const m = TwaManifest.fromWebManifestJson(new URL('https://ape-outbreak.vercel.app/manifest.webmanifest'), w);
m.packageId = 'app.db10.apeoutbreak'; m.appVersionCode = 1; m.appVersionName = '1.0.0';
m.orientation = 'landscape'; m.isMetaQuest = true; m.webManifestUrl = new URL(ICONS+'/manifest.webmanifest'); m.signingKey = {path: process.env.KEYSTORE, alias:'androiddebugkey'};
await new TwaGenerator().createTwaProject(process.cwd()+'/proj', m, new ConsoleLog('gen'));
console.log('ok', m.host, m.startUrl);
