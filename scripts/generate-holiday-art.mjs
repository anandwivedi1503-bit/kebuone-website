import sharp from "sharp";
import { writeFile } from "node:fs/promises";

// Original EVUDDY campaign illustrations. Text is rendered separately by the UI.
const star = (x, y, r, color) => `<path d="M ${x} ${y-r} Q ${x+1} ${y-1} ${x+r} ${y} Q ${x+1} ${y+1} ${x} ${y+r} Q ${x-1} ${y+1} ${x-r} ${y} Q ${x-1} ${y-1} ${x} ${y-r}" fill="${color}"/>`;
function firework(x,y,color) {
  return `<g opacity=".85">${Array.from({length:24},(_,i)=>{
    const a=i*Math.PI/12, r=54+(i%3)*10;
    return `<path d="M${x+Math.cos(a)*15} ${y+Math.sin(a)*15} Q${x+Math.cos(a)*r*.7} ${y+Math.sin(a)*r*.7-6} ${x+Math.cos(a)*r} ${y+Math.sin(a)*r}" stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="${x+Math.cos(a)*(r+7)}" cy="${y+Math.sin(a)*(r+7)}" r="2" fill="${color}"/>`;
  }).join("")}</g>`;
}
// Compose the actual EVUDDY city photograph with the holiday art direction.
// A compact embedded JPEG keeps the SVG and WebP visually identical.
const cityPhoto = await sharp(new URL("../public/brand/scene-film-poster.png", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,""))
  .resize(960,640,{fit:"cover"}).jpeg({quality:88}).toBuffer();
function poster(kind) {
  const christmas = kind === "christmas";
  const ornaments = christmas ? Array.from({length:11},(_,i)=>{
    const x=30+i*90, y=15+(i*37)%55, r=5+(i%3)*2;
    return `<path d="M${x} 0 V${y}" stroke="#d6ad6b" stroke-width="1.5"/><rect x="${x-3}" y="${y}" width="6" height="5" rx="1" fill="#e4c388"/><circle cx="${x}" cy="${y+r+4}" r="${r}" fill="url(#ornament)"/><circle cx="${x-r*.3}" cy="${y+r*.6+4}" r="${r*.22}" fill="#fff1c1" opacity=".8"/>`;
  }).join("") : firework(150,100,"#ffd684")+firework(400,75,"#ffc5a1")+firework(745,100,"#ffe7aa");
  const bokeh=Array.from({length:42},(_,i)=>{
    const x=(i*137+11)%960,y=(i*53+9)%150;
    return `<circle cx="${x}" cy="${y}" r="${2+i%4}" fill="#ffda88" opacity=".55"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="960" height="640" viewBox="0 0 960 640">
    <defs>
      <linearGradient id="tint" x2="0" y2="1"><stop stop-color="${christmas?"#082f2c":"#161738"}" stop-opacity=".76"/><stop offset=".4" stop-color="${christmas?"#124d3a":"#32234f"}" stop-opacity=".26"/><stop offset="1" stop-color="#081b1d" stop-opacity=".28"/></linearGradient>
      <linearGradient id="ornament" x2=".7" y2="1"><stop stop-color="#ffe3a0"/><stop offset=".28" stop-color="#c84d35"/><stop offset=".7" stop-color="#8c1e29"/><stop offset="1" stop-color="#e5a259"/></linearGradient>
      <radialGradient id="vignette"><stop offset=".48" stop-color="#031b17" stop-opacity="0"/><stop offset="1" stop-color="#031b17" stop-opacity=".55"/></radialGradient>
    </defs>
    <image width="960" height="640" xlink:href="data:image/jpeg;base64,${cityPhoto.toString("base64")}"/>
    <rect width="960" height="640" fill="url(#tint)"/>
    <rect width="960" height="640" fill="url(#vignette)"/>
    ${bokeh}${ornaments}
    ${christmas ? `<path d="M0 18 Q240 82 480 18 T960 18" fill="none" stroke="#e5be79" stroke-width="2" opacity=".85"/>
      ${Array.from({length:18},(_,i)=>star(20+i*54,48+14*Math.sin(i*.7),5,"#ffe3a0")).join("")}` : ""}
    <rect x="12" y="12" width="936" height="616" rx="19" fill="none" stroke="#e7c47d" stroke-opacity=".45" stroke-width="1.5"/>
  </svg>`;
}
for (const kind of ["christmas","newyear"]) {
  const svg=poster(kind);
  await writeFile(new URL(`../public/brand/${kind}-campaign.svg`,import.meta.url),svg);
  await sharp(Buffer.from(svg)).webp({quality:88}).toFile(new URL(`../public/brand/${kind}-campaign.webp`,import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,""));
}
