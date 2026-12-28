// MeshPilot · ZIP32 writer and local-only raster I/O.
const IO = (() => {
  'use strict';
  const crcTable = Uint32Array.from({length:256}, (_,n) => {
    for (let k=0;k<8;k++) n=(n>>>1) ^ ((n&1) ? 0xedb88320 : 0);
    return n;
  });

  function zip(entries) {
    if (entries.length>65535) throw Error('Too many files for a ZIP32 archive.');
    const encoder=new TextEncoder(), used=new Set(), parts=[], directory=[];
    let offset=0, size=0;
    for (const entry of entries) {
      let name=String(entry.name).normalize('NFC').split(/[\\/]/).pop()
        .replace(/[\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069]/g,'_')
        .replace(/^[. ]+|[. ]+$/g,'') || 'asset';
      if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) name='_'+name;
      const ext=name.match(/\.[a-z0-9]{1,12}$/i)?.[0] || '';
      const stem=[...name.slice(0,name.length-ext.length)].slice(0,58).join('');
      name=stem+ext;
      let seq=1;
      while (used.has(name.toLowerCase())) name=stem+'-'+(++seq)+ext;
      used.add(name.toLowerCase());
      const file=encoder.encode(name);
      const bytes=typeof entry.data==='string' ? encoder.encode(entry.data) : entry.data;
      if (!(bytes instanceof Uint8Array)) throw Error('Expected text or bytes.');
      if (offset+size+bytes.length+file.length*2+98>0xffffffff)
        throw Error('Archive too large. Export fewer files.');
      let crc=-1;
      for (let i=0;i<bytes.length;i++) crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
      const local=new Uint8Array(30), h=new DataView(local.buffer);
      h.setUint32(0,0x04034b50,true);
      h.setUint16(4,20,true);
      h.setUint16(6,0x800,true); // UTF-8
      h.setUint16(12,33,true); // 1980-01-01
      h.setUint32(14,~crc,true);
      h.setUint32(18,bytes.length,true);
      h.setUint32(22,bytes.length,true);
      h.setUint16(26,file.length,true);
      const central=new Uint8Array(46), c=new DataView(central.buffer);
      c.setUint32(0,0x02014b50,true);
      c.setUint16(4,20,true);
      central.set(local.subarray(4),6);
      c.setUint32(42,offset,true);
      parts.push(local,file,bytes);
      directory.push(central,file);
      offset+=30+file.length+bytes.length;
      size+=46+file.length;
    }
    const end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,entries.length,true);
    end.setUint16(10,entries.length,true);
    end.setUint32(12,size,true);
    end.setUint32(16,offset,true);
    return new Blob([...parts,...directory,end],{type:'application/zip'});
  }

  function header(buffer) {
    const d=new DataView(buffer), len=d.byteLength;
    const b=i=>d.getUint8(i), u=i=>d.getUint16(i), n=i=>d.getUint32(i);
    const le=i=>d.getUint32(i,true);
    const tag=i=>String.fromCharCode(b(i),b(i+1),b(i+2),b(i+3));
    const bad=()=>{throw Error('Choose a valid static PNG, JPEG or WebP image.')};
    if (len<24) bad();
    if (n(0)===0x89504e47 && n(4)===0x0d0a1a0a && n(8)===13 && tag(12)==='IHDR') {
      for (let i=33;i+12<=len && i<2097152;i+=12+n(i)) {
        if (tag(i+4)==='acTL' || tag(i+4)==='IHDR') bad();
        if (tag(i+4)==='IDAT') return ['image/png',n(16),n(20)];
      }
    } else if (u(0)===0xffd8) {
      let dims;
      for (let i=2;i+3<len;) {
        if (b(i)!==255) bad();
        while (i<len && b(i)===255) i++;
        if (i+3>len) bad();
        const marker=b(i++), size=u(i);
        if (size<2 || i+size>len) bad();
        if (marker===218 && dims) return dims;
        if (marker>=192 && marker<=207 && ![196,200,204].includes(marker)) {
          if (dims || marker>194 || size<8) bad();
          dims=['image/jpeg',u(i+5),u(i+3)];
        }
        i+=size;
      }
    } else if (tag(0)==='RIFF' && le(4)+8===len && tag(8)==='WEBP') {
      let w,h;
      for (let i=12;i+8<=len;) {
        const key=tag(i), count=le(i+4), p=i+8;
        if (p+count>len || key==='ANIM' || key==='ANMF') bad();
        if (key==='VP8X') {
          if (i!==12 || count!==10 || (b(p)&2)) bad();
          w=1+(le(p+4)&0xffffff);
          h=1+(le(p+6)>>>8);
        }
        if (key==='VP8 ' || key==='VP8L') {
          let x,y;
          if (key==='VP8 ') {
            if (count<10 || (n(p+2)&0xffffff)!==0x9d012a) bad();
            x=d.getUint16(p+6,true)&16383;
            y=d.getUint16(p+8,true)&16383;
          } else {
            if (count<5 || b(p)!==47) bad();
            const bits=le(p+1);
            x=1+(bits&16383);
            y=1+((bits>>>14)&16383);
          }
          if (w && (x!==w || y!==h)) bad();
          return ['image/webp',x,y];
        }
        i=p+count+(count&1);
      }
    }
    bad();
  }

  const urls=new Set();
  function release(url) {
    if (urls.delete(url)) URL.revokeObjectURL(url);
  }
  async function decode(url) {
    if (!urls.has(url)) throw Error('Choose a local texture first.');
    const img=new Image();
    img.src=url;
    try { await img.decode(); }
    catch { throw Error('The browser could not decode this texture.'); }
    return img;
  }
  async function image(file) {
    if (!(file instanceof Blob) || file.size>12*1024*1024)
      throw Error('Choose a texture up to 12 MiB.');
    const bytes=await file.arrayBuffer();
    const [type,w,h]=header(bytes);
    if (!w || !h || w*h>32e6 || Math.max(w,h)>16384)
      throw Error('Texture limit is 32 megapixels and 16,384 pixels per side.');
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    urls.add(url);
    try {
      // Modern HTMLImageElement dimensions and drawImage include EXIF orientation.
      const {naturalWidth:width,naturalHeight:height}=await decode(url);
      if (!(width===w && height===h || width===h && height===w))
        throw Error('Texture dimensions do not match its header.');
      return {width,height,url};
    } catch (e) { release(url); throw e; }
  }
  async function resize(url,maxEdge,type="image/png",quality=0.82) {
    if (!Number.isInteger(maxEdge) || maxEdge<1) throw Error('Choose a positive size.');
    const img=await decode(url), w=img.naturalWidth, h=img.naturalHeight;
    const scale=Math.min(1,maxEdge/Math.max(w,h));
    const cv=document.createElement('canvas');
    cv.width=Math.max(1,Math.round(w*scale));
    cv.height=Math.max(1,Math.round(h*scale));
    const ctx=cv.getContext('2d');
    if (!ctx) throw Error('Canvas unavailable.');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(img,0,0,cv.width,cv.height);
    return new Promise((resolve,reject)=>cv.toBlob(result=>{
      cv.width=cv.height=1;
      if (result && result.type===type) resolve(result);
      else reject(Error('Texture encoding failed.'));
    },type,quality));
  }
  return {zip,image,resize,release};
})();
