// Only bytes from bounded raster Files reach a decoder. No network URLs, SVG,
// filename, EXIF or original bytes are persisted. The canvas is the encoding boundary.
const MAX_INPUT = 10 * 1024 * 1024, EDGE = 1800;
const MAX_JPEG = 350 * 1024, PREFIX = 'data:image/jpeg;base64,';
const badImage = () => Error('Choose a valid PNG, JPEG or WebP screenshot.');
function dimensions(w: number, h: number) {
  if (!w || !h || w > 8192 || h > 8192 || w * h > 24_000_000) throw Error('Screenshot dimensions are too large. Crop the image and try again.');
  return [w, h] as const;
}
const label = (b: Uint8Array, p: number, size: number) => String.fromCharCode(...b.subarray(p,p+size));
function jpegDimensions(b: Uint8Array, clean: boolean) {
  if (b[0] !== 255 || b[1] !== 216 || b[b.length-2] !== 255 || b[b.length-1] !== 217) throw badImage();
  let result: readonly [number, number] | undefined, quantization=false, huffman=false;
  for (let p=2; p+3 < b.length;) {
    if (b[p++] !== 255) throw badImage();
    while (b[p] === 255) p++;
    const mark=b[p++], n=b[p]*256+b[p+1];
    if (n<2 || p+n>b.length) throw badImage();
    if (mark===0xda && result) {
      if (clean) {
        if (!quantization || !huffman || n < 8 || p+n >= b.length-2) throw badImage();
        // Canvas JPEGs have one baseline scan. Reject appended files, private
        // comment/APP segments or an earlier EOI, not just a matching last byte.
        for (let i=p+n; i<b.length-2; i++) if (b[i]===255 && b[++i]!==0) throw badImage();
      }
      return result;
    }
    if (clean) {
      if (mark===0xdb) quantization=true;
      else if (mark===0xc4) huffman=true;
      else if (mark===0xe0) { if (n!==16 || label(b,p+2,5)!=='JFIF\0' || b[p+14] || b[p+15]) throw badImage(); }
      else if (mark===0xe2) { if (n<148 || n>32768 || label(b,p+2,14)!=='ICC_PROFILE\0\x01\x01' || label(b,p+52,4)!=='acsp') throw badImage(); }
      else if (mark!==0xc0) throw badImage();
    }
    if (mark === 0xc0 || mark === 0xc1 || mark === 0xc2) {
      if (n < 8 || result) throw badImage();
      result = dimensions(b[p+5]*256+b[p+6], b[p+3]*256+b[p+4]);
    }
    p+=n;
  }
  throw badImage();
}
function inspectInput(b: Uint8Array, type: string) {
  const view = new DataView(b.buffer,b.byteOffset,b.byteLength);
  if (type === 'image/jpeg') return jpegDimensions(b,false);
  if (type === 'image/png' && b.length>=33 && label(b,0,8)==='\x89PNG\r\n\x1a\n' && view.getUint32(8)===13 && label(b,12,4)==='IHDR') {
    const shape=dimensions(view.getUint32(16),view.getUint32(20));
    for (let p=33;p+12<=b.length;) {
      const chunk=label(b,p+4,4), length=view.getUint32(p);
      if (p+12+length>b.length || chunk==='acTL') throw badImage();
      if (chunk==='IDAT') return shape;
      p+=12+length;
    }
  }
  if (type === 'image/webp' && b.length>=25 && label(b,0,4)==='RIFF' && label(b,8,4)==='WEBP' && view.getUint32(4,true)===b.length-8) {
    const le24=(p:number)=>b[p]+256*b[p+1]+65536*b[p+2];
    let canvasSize: readonly [number,number] | undefined;
    for (let p=12;p+8<=b.length;) {
      const chunk=label(b,p,4), n=view.getUint32(p+4,true), q=p+8;
      if (q+n>b.length || chunk==='ANIM' || chunk==='ANMF') throw badImage();
      if (chunk==='VP8X') {
        if (n!==10 || (b[q]&2)) throw badImage();
        canvasSize=dimensions(le24(q+4)+1,le24(q+7)+1);
      }
      let frame: readonly [number,number] | undefined;
      if (chunk==='VP8 ' && n>=10 && label(b,q+3,3)==='\x9d\x01\x2a') frame=dimensions(view.getUint16(q+6,true)&0x3fff,view.getUint16(q+8,true)&0x3fff);
      if (chunk==='VP8L' && n>=5 && b[q]===0x2f) { const bits=view.getUint32(q+1,true); frame=dimensions((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1); }
      if (frame) {
        if (canvasSize && (frame[0]!==canvasSize[0] || frame[1]!==canvasSize[1])) throw badImage();
        return frame;
      }
      p=q+n+(n%2);
    }
  }
  throw badImage();
}
export function checkReviewJpeg(data: unknown): asserts data is string {
  if (typeof data !== 'string' || !data.startsWith(PREFIX) || data.length > PREFIX.length + 4*Math.ceil(MAX_JPEG/3)) throw badImage();
  const encoded = data.slice(PREFIX.length), binary = atob(encoded);
  if (!binary.length || binary.length > MAX_JPEG || btoa(binary)!==encoded) throw badImage();
  const bytes = new Uint8Array(binary.length);
  for (let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
  const shape = jpegDimensions(bytes,true);
  if (Math.max(...shape)>EDGE) throw badImage();
}
export async function prepareTradeImage(file: File): Promise<{id: string; data: string}> {
  if (!(file instanceof File) || !['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size) throw badImage();
  if (file.size>MAX_INPUT) throw Error('Choose a screenshot under 10 MiB.');
  inspectInput(new Uint8Array(await file.arrayBuffer()),file.type);
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try {
    const [w,h]=dimensions(bitmap.width,bitmap.height);
    for (const edge of [EDGE,1440,1080,800]) {
      const scale=Math.min(1,edge/Math.max(w,h));
      canvas.width=Math.max(1,Math.round(w*scale)); canvas.height=Math.max(1,Math.round(h*scale));
      const g=canvas.getContext('2d',{alpha:false}); if (!g) throw badImage();
      g.fillStyle='#fff'; g.fillRect(0,0,canvas.width,canvas.height); g.imageSmoothingQuality='high'; g.drawImage(bitmap,0,0,canvas.width,canvas.height);
      for (const quality of [.88,.76,.64]) {
        const blob=await new Promise<Blob|null>(ok=>canvas.toBlob(ok,'image/jpeg',quality));
        if (!blob || blob.type!=='image/jpeg') throw badImage();
        if (blob.size>MAX_JPEG) continue;
        const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result)); reader.onerror=()=>reject(badImage()); reader.readAsDataURL(blob);});
        checkReviewJpeg(data); return {id:crypto.randomUUID(),data};
      }
    }
    throw Error('Crop the screenshot to fit the 350 KiB image limit.');
  } finally { bitmap.close(); canvas.width=canvas.height=0; }
}
