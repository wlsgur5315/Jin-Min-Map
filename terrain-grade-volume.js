/* Parcel-clipped, absolute-elevation cut/fill preview. */
(function(){
'use strict';
const ID='terrain-grade-volume';
let cachedGrid=null,cachedParcel=null,terrain=[],layer=null;
function sample(g,x,y){
 const u=(x-g.w)/(g.e-g.w)*(g.gridN-1),v=(g.n-y)/(g.n-g.s)*(g.gridN-1),i=Math.max(0,Math.min(g.gridN-2,Math.floor(u))),j=Math.max(0,Math.min(g.gridN-2,Math.floor(v))),a=u-i,b=v-j;
 const z=[g.values[j*g.gridN+i],g.values[j*g.gridN+i+1],g.values[(j+1)*g.gridN+i],g.values[(j+1)*g.gridN+i+1]];
 return z.every(Number.isFinite)?z[0]*(1-a)*(1-b)+z[1]*a*(1-b)+z[2]*(1-a)*b+z[3]*a*b:null;
}
function prepare(g,parcel){
 if(cachedGrid===g&&cachedParcel===parcel)return;
 terrain=[];cachedGrid=g;cachedParcel=parcel;
 const N=g.gridN-1;
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const p=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]].map(([i,j])=>[g.w+(g.e-g.w)*i/N,g.n-(g.n-g.s)*j/N]);
  for(const ids of [[0,1,2],[0,2,3]]){
   const t=ids.map(i=>p[i]);const clipped=turf.intersect(turf.featureCollection([parcel,turf.polygon([[...t,t[0]]])]));
   if(!clipped)continue;
   const polys=clipped.geometry.type==='Polygon'?[clipped.geometry.coordinates]:clipped.geometry.coordinates;
   for(const rings of polys)for(const tri of turf.tesselate(turf.polygon(rings)).features){
    const pts=tri.geometry.coordinates[0].slice(0,3).map(q=>[q[0],q[1],sample(g,...q)]);
    if(pts.every(q=>Number.isFinite(q[2])))terrain.push(pts);
   }
  }
 }
}
function clip(points,h,sign){
 const out=[];
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],da=sign*(a[2]-h),db=sign*(b[2]-h);
  if(da>=0)out.push(a);
  if((da<0&&db>0)||(da>0&&db<0)){const t=da/(da-db);out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),h])}
 }
 return out;
}
function build(g,parcel,h,isolated=false,basement=null){
 prepare(g,parcel);
 const zs=terrain.flatMap(t=>t.map(p=>p[2])),lo=zs.length?Math.min(...zs):0,hi=zs.length?Math.max(...zs):0;
 const pad=Math.max(1,(hi-lo)*.25),span=Math.max(turf.distance([g.w,g.s],[g.e,g.s],{units:'meters'}),turf.distance([g.w,g.s],[g.w,g.n],{units:'meters'}));
 const bottom=lo-pad-Math.max(2,span*.05),referenceHeight=(lo+hi)/2;
 const origin=maplibregl.MercatorCoordinate.fromLngLat([(g.w+g.e)/2,(g.s+g.n)/2],referenceHeight),triangles=[],lines=[],groundLines=[],basementLines=[];
 const xyz=p=>{const m=maplibregl.MercatorCoordinate.fromLngLat(p,p[2]);return[m.x-origin.x,m.y-origin.y,m.z-origin.z]};
 const add=(a,b,c,color)=>{const p=[a,b,c].map(xyz),u=p[1].map((v,i)=>v-p[0][i]),v=p[2].map((q,i)=>q-p[0][i]);if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])<1e-30)return;triangles.push({p,color,center:p[0].map((v,i)=>(v+p[1][i]+p[2][i])/3)})};
 const fan=(p,color)=>{for(let i=1;i+1<p.length;i++)add(p[0],p[i],p[i+1],color)};
 const key=p=>p.slice(0,2).map(v=>v.toFixed(9)).join(',');
 for(const [sign,color]of [[1,[.91,.24,.20,.36]],[-1,[.15,.48,.95,.4]]]){
  const edges=new Map();
  for(const tri of terrain){
   const p=clip(tri,h,sign);if(p.length<3||p.every(q=>Math.abs(q[2]-h)<1e-7))continue;
   // Use one tinted ground surface; the shared grade plane supplies the flat face.
   fan(p,sign>0?[.78,.43,.40,.42]:[.42,.58,.73,.38]);
   for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],k=[key(a),key(b)].sort().join('|');const prev=edges.get(k);if(prev)prev.count++;else edges.set(k,{a,b,count:1})}
  }
  for(const {a,b,count} of edges.values())if(count===1){const A=[a[0],a[1],h],B=[b[0],b[1],h];add(a,b,B,color);add(a,B,A,color)}
 }
 // Flat triangles coincide with the grade plane and need no second surface.
 if(isolated&&terrain.length){
  const edges=new Map();
  for(const t of terrain){
   fan(t.map(p=>[p[0],p[1],bottom]),[.32,.30,.27,1]);
   for(let i=0;i<3;i++){const a=t[i],b=t[(i+1)%3],k=[key(a),key(b)].sort().join('|');const prev=edges.get(k);if(prev)prev.count++;else edges.set(k,{a,b,count:1})}
  }
  for(const {a,b,count}of edges.values())if(count===1){
   const points=[a];if((a[2]-h)*(b[2]-h)<0){const t=(h-a[2])/(b[2]-a[2]);points.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),h])}points.push(b);
   for(let i=1;i<points.length;i++){const p=points[i-1],q=points[i],A=[p[0],p[1],bottom],B=[q[0],q[1],bottom],topA=[p[0],p[1],Math.min(p[2],h)],topB=[q[0],q[1],Math.min(q[2],h)];add(topA,topB,B,[.46,.43,.38,1]);add(topA,B,A,[.46,.43,.38,1])}
   groundLines.push(xyz(a),xyz(b))
  }
 }
 const polys=parcel.geometry.type==='Polygon'?[parcel.geometry.coordinates]:parcel.geometry.coordinates;
 for(const rings of polys){
  for(const t of turf.tesselate(turf.polygon(rings)).features)fan(t.geometry.coordinates[0].slice(0,3).map(q=>[...q,h]),[1,.90,.58,.10]);
  for(const ring of rings)for(let i=1;i<ring.length;i++)lines.push(xyz([...ring[i-1],h]),xyz([...ring[i],h]));
 }
 // A user-drawn basement footprint is shown as a translucent cutaway below the planned grade.
 if(basement?.geometry&&Number.isFinite(basement.bottom)&&basement.bottom<h){
  const bg=basement.geometry,bpolys=bg.type==='Polygon'?[bg.coordinates]:bg.type==='MultiPolygon'?bg.coordinates:[];
  for(const rings of bpolys){
   const outer=rings[0]||[];
   for(let i=1;i<outer.length;i++){
    const a=outer[i-1],b=outer[i],at=[a[0],a[1],h],bt=[b[0],b[1],h],ab=[a[0],a[1],basement.bottom],bb=[b[0],b[1],basement.bottom];
    add(at,bt,bb,[.74,.12,.10,.68]);add(at,bb,ab,[.74,.12,.10,.68]);basementLines.push(xyz(at),xyz(bt));
   }
   try{for(const t of turf.tesselate(turf.polygon([outer])).features)fan(t.geometry.coordinates[0].slice(0,3).map(q=>[q[0],q[1],basement.bottom]),[.95,.28,.20,.62])}catch(e){}
  }
 }
 const frameRadius=Math.max(1e-12,...[g.w,g.e].flatMap(x=>[g.s,g.n].flatMap(y=>[bottom,hi+pad].map(z=>Math.hypot(...xyz([x,y,z]))))));
 return {origin,triangles,lines,groundLines,frameRadius,reference:parcel,grade:h,lo:lo-pad,hi:hi+pad,bottom};
}
function create(map){
 return {id:ID,type:'custom',renderingMode:'3d',data:null,
 onAdd(m,gl){
  const shader=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s};
  const vs=shader(gl.VERTEX_SHADER,'attribute vec3 p;attribute vec4 c;uniform mat4 matrix;varying vec4 color;void main(){gl_Position=matrix*vec4(p,1.);color=c;}');
  const fs=shader(gl.FRAGMENT_SHADER,'precision mediump float;varying vec4 color;void main(){gl_FragColor=vec4(color.rgb*color.a,color.a);}');
  this.program=gl.createProgram();gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.linkProgram(this.program);gl.deleteShader(vs);gl.deleteShader(fs);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
  this.buffer=gl.createBuffer();this.vao=gl.createVertexArray();this.matrix=gl.getUniformLocation(this.program,'matrix');this.p=gl.getAttribLocation(this.program,'p');this.c=gl.getAttribLocation(this.program,'c');
 },
 render(gl,projection){
  if(!this.data)return;
  const mat=projection?.defaultProjectionData?.mainMatrix||projection?.modelViewProjectionMatrix||projection;if(!mat||mat.length!==16)return;
  const {origin,triangles,lines,basementLines=[]}=this.data,M=Array.from(mat);
  for(let r=0;r<4;r++)M[12+r]=mat[r]*origin.x+mat[4+r]*origin.y+mat[8+r]*origin.z+mat[12+r];
  const depth=t=>{const p=t.center;return(M[2]*p[0]+M[6]*p[1]+M[10]*p[2]+M[14])/(M[3]*p[0]+M[7]*p[1]+M[11]*p[2]+M[15])};
  triangles.sort((a,b)=>depth(b)-depth(a));const data=[];for(const t of triangles)for(const p of t.p)data.push(...p,...t.color);const count=data.length/7;for(const p of lines)data.push(...p,1,.9,.49,.8);const basementLineStart=data.length/7;for(const p of basementLines)data.push(...p,1,.25,.18,.95);
  const old={vao:gl.getParameter(gl.VERTEX_ARRAY_BINDING),buffer:gl.getParameter(gl.ARRAY_BUFFER_BINDING),program:gl.getParameter(gl.CURRENT_PROGRAM),depth:gl.isEnabled(gl.DEPTH_TEST),mask:gl.getParameter(gl.DEPTH_WRITEMASK),cull:gl.isEnabled(gl.CULL_FACE),blend:gl.isEnabled(gl.BLEND),src:gl.getParameter(gl.BLEND_SRC_RGB),dst:gl.getParameter(gl.BLEND_DST_RGB),sa:gl.getParameter(gl.BLEND_SRC_ALPHA),da:gl.getParameter(gl.BLEND_DST_ALPHA)};
  // Draw through the opaque base map so below-ground cut surfaces remain visible.
  gl.useProgram(this.program);gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(this.p);gl.vertexAttribPointer(this.p,3,gl.FLOAT,false,28,0);gl.enableVertexAttribArray(this.c);gl.vertexAttribPointer(this.c,4,gl.FLOAT,false,28,12);gl.uniformMatrix4fv(this.matrix,false,new Float32Array(M));
  gl.disable(gl.DEPTH_TEST);gl.depthMask(false);gl.disable(gl.CULL_FACE);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArrays(gl.TRIANGLES,0,count);gl.drawArrays(gl.LINES,count,lines.length+basementLines.length);
  gl.bindVertexArray(old.vao);gl.bindBuffer(gl.ARRAY_BUFFER,old.buffer);gl.useProgram(old.program);gl.depthMask(old.mask);for(const [cap,on]of [[gl.DEPTH_TEST,old.depth],[gl.CULL_FACE,old.cull],[gl.BLEND,old.blend]])on?gl.enable(cap):gl.disable(cap);gl.blendFuncSeparate(old.src,old.dst,old.sa,old.da);
 },
 onRemove(m,gl){gl.deleteBuffer(this.buffer);gl.deleteVertexArray(this.vao);gl.deleteProgram(this.program)}
 };
}
let solo=null;
function closeSolo(){if(!solo)return;solo.observer.disconnect();cancelAnimationFrame(solo.frame);solo.root.remove();solo=null}
function showSolo(map,data){
 if(!solo){
  const root=document.createElement('div');root.id='terrainParcelSolo';root.style.cssText='position:absolute;inset:0;z-index:10;background:#0c1726;touch-action:none;overflow:hidden';
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','선택 필지 입체 모형 · 드래그로 회전');canvas.tabIndex=0;canvas.style.cssText='width:100%;height:100%;display:block;touch-action:none';root.appendChild(canvas);
  const bar=document.createElement('div');bar.style.cssText='position:absolute;left:12px;right:12px;bottom:14px;display:flex;gap:6px;flex-wrap:wrap;align-items:center';
  const text=document.createElement('span');text.textContent='선택 필지 단독 · 드래그 회전 · WASD 이동 · Q/E 회전 · R/F 기울기';text.style.cssText='font-size:12px;color:#cbd5e1;margin-right:auto;background:#0c1726cc;padding:6px';bar.appendChild(text);
  root.appendChild(bar);map.getContainer().appendChild(root);
  solo={root,canvas,data,yaw:-.55,pitch:.9,zoom:1,panX:0,panY:0,frame:0,points:new Map()};
  const request=()=>{if(solo&&!solo.frame)solo.frame=requestAnimationFrame(()=>{if(solo){solo.frame=0;drawSolo()}})};
  solo.request=request;solo.observer=new ResizeObserver(request);solo.observer.observe(root);
  canvas.focus({preventScroll:true});
  for(const [title,action]of [['−',()=>solo.zoom=Math.max(.4,solo.zoom/1.2)],['＋',()=>solo.zoom=Math.min(3,solo.zoom*1.2)],['위에서',()=>solo.pitch=0],['화면 맞춤',()=>{solo.fitRadius=Math.max(solo.data.frameRadius,...solo.data.triangles.flatMap(t=>t.p.map(p=>Math.hypot(...p))));solo.zoom=1;solo.panX=solo.panY=0}],['시점 초기화',()=>{solo.yaw=-.55;solo.pitch=.9;solo.zoom=1;solo.panX=solo.panY=0;solo.fitRadius=null}]]){const b=document.createElement('button');b.type='button';b.textContent=title;b.style.cssText='width:auto;min-width:44px;min-height:44px';b.onclick=e=>{e.stopPropagation();action();request()};bar.appendChild(b)}
  const distance=()=>{const p=[...solo.points.values()];return p.length===2?Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y):0};
  canvas.onpointerdown=e=>{e.preventDefault();e.stopPropagation();canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);solo.points.set(e.pointerId,{x:e.clientX,y:e.clientY})};
  canvas.onpointermove=e=>{if(!solo.points.has(e.pointerId))return;e.preventDefault();e.stopPropagation();const prev=solo.points.get(e.pointerId),before=distance();solo.points.set(e.pointerId,{x:e.clientX,y:e.clientY});if(solo.points.size===1){solo.yaw-=(e.clientX-prev.x)*.008;solo.pitch=Math.max(0,Math.min(Math.PI/2,solo.pitch-(e.clientY-prev.y)*.006))}else if(before>0)solo.zoom=Math.max(.4,Math.min(3,solo.zoom*distance()/before));request()};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>solo?.points.delete(e.pointerId);
  canvas.onwheel=e=>{e.preventDefault();e.stopPropagation();solo.zoom=Math.max(.4,Math.min(3,solo.zoom*Math.exp(-e.deltaY*.001)));request()};

  for(const type of ['click','dblclick','mousedown','touchstart','touchmove'])root.addEventListener(type,e=>e.stopPropagation());
 }
 if(solo.data.reference!==data.reference){solo.fitRadius=null;solo.panX=solo.panY=0;solo.zoom=1}solo.data=data;solo.request();
}
function drawSolo(){
 const {canvas,root,data,yaw,pitch,zoom}=solo,w=root.clientWidth,h=root.clientHeight;if(!w||!h)return;
 const dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=w*dpr;canvas.height=h*dpr;const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);ctx.fillStyle='#0c1726';ctx.fillRect(0,0,w,h);
 const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),radius=solo.fitRadius||data.frameRadius,scale=Math.min(w*.43,h*.36)/Math.max(radius,1e-12)*zoom;
 const project=p=>{const x=p[0]*cy-p[1]*sy,y=p[0]*sy+p[1]*cy;return[w/2+solo.panX+x*scale,h*.47+solo.panY+(y*cp-p[2]*sp)*scale,y*sp+p[2]*cp]};
 const tris=data.triangles.map(t=>({p:t.p.map(project),color:t.color}));tris.sort((a,b)=>a.p.reduce((v,p)=>v+p[2],0)-b.p.reduce((v,p)=>v+p[2],0));
 for(const t of tris){ctx.beginPath();t.p.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();const c=t.color;ctx.fillStyle=`rgba(${c[0]*255},${c[1]*255},${c[2]*255},${c[3]})`;ctx.fill()}
 const line=(points,color)=>{ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();for(let i=0;i<points.length;i+=2){const a=project(points[i]),b=project(points[i+1]);ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1])}ctx.stroke()};line(data.groundLines||[],'#d8e4df');line(data.lines,'#ffe48a');line(data.basementLines||[],'#ff705f');
 // Fixed elevation scale; only its grade marker follows the input.
 const rx=w-65,rt=130,rb=Math.max(rt+60,h-120),Y=z=>rb-(z-data.lo)/(data.hi-data.lo)*(rb-rt);
 if(w>260&&h>320){ctx.fillStyle='#0c1726dd';ctx.fillRect(rx-12,rt-28,77,rb-rt+55);ctx.strokeStyle='#75869c';ctx.beginPath();ctx.moveTo(rx,rt);ctx.lineTo(rx,rb);ctx.stroke();ctx.font='11px system-ui';ctx.fillStyle='#b8c6d7';ctx.fillText('표고 m',rx-6,rt-12);
 for(let i=0;i<=4;i++){const z=data.lo+(data.hi-data.lo)*i/4,y=Y(z);ctx.beginPath();ctx.moveTo(rx-4,y);ctx.lineTo(rx+4,y);ctx.stroke();ctx.fillText(z.toFixed(1),rx+9,y+4)}
 const gy=Math.max(rt,Math.min(rb,Y(data.grade)));ctx.fillStyle='#ffe48a';ctx.beginPath();ctx.moveTo(rx-10,gy);ctx.lineTo(rx-20,gy-5);ctx.lineTo(rx-20,gy+5);ctx.closePath();ctx.fill();ctx.fillText('계획 '+data.grade.toFixed(1),rx-74,gy-9);
 }
 ctx.fillStyle='#e2e8f0';ctx.font='bold 14px system-ui';ctx.fillText('필지 지형 모형',18,80);ctx.font='12px system-ui';ctx.fillStyle='#a8b8ca';ctx.fillText('측면은 모형 표현용 · 지층/굴착 깊이를 의미하지 않음',18,101);
}

window.JinTerrainVolume={
 isSolo(){return !!solo},
 navigate({x=0,y=0,turn=0,tilt=0,zoom=0,dt=0,speed=1,north=false}){
  if(!solo)return;
  if(north)solo.yaw=0;
  const distance=280*dt*speed,length=Math.hypot(x,y);
  if(length){solo.panX-=x/length*distance;solo.panY-=y/length*distance}
  solo.yaw-=turn*55*Math.PI/180*dt*speed;
  solo.pitch=Math.max(0,Math.min(Math.PI/2,solo.pitch+tilt*32*Math.PI/180*dt*speed));
  solo.zoom=Math.max(.4,Math.min(3,solo.zoom*Math.pow(2,zoom*1.2*dt*speed)));
  solo.request();
 },
 update(map,g,parcel,h,isolated=false,basement=null){const data=build(g,parcel,h,isolated,basement);if(isolated){if(map.getLayer(ID))map.removeLayer(ID);layer=null;showSolo(map,data);return}closeSolo();if(!map.getLayer(ID)){layer=create(map);map.addLayer(layer)}layer.data=data;map.triggerRepaint()},
 clear(map){closeSolo();if(map.getLayer(ID))map.removeLayer(ID);layer=null;map.triggerRepaint()},
 build
};
})();
