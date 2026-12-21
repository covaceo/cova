// Decodable 1800x1800 baseline gray JPEG at an exact byte boundary. No library or disk I/O.
// Each 8x8 block has DC, three AC zero runs, and EOB. A +/-1 DC delta adds one bit.
export function exactSizeJpeg(target) {
  const segment=(m,data)=>Buffer.from([255,m,(data.length+2)>>8,(data.length+2)&255,...data]);
  const dc=Array(16).fill(0), ac=Array(16).fill(0); dc[7]=2; ac[2]=1; ac[14]=1;
  const header=Buffer.concat([Buffer.from([255,216]),segment(219,[0,...Array(64).fill(1)]),
    segment(192,[8,7,8,7,8,1,1,17,0]),segment(196,[0,...dc,0,1,16,...ac,0,240]),segment(218,[1,1,0,0,63,0])]);
  const blocks=225*225, entropy=Buffer.alloc(target-header.length-2), changes=entropy.length*8-blocks*56;
  if(changes<0 || changes>blocks) throw new Error('Target outside fixture bounds');
  const setOne=i=>{entropy[i>>3] |= 128>>(i%8);};
  for(let n=0;n<blocks;n++) {
    let bit=n*56+Math.min(n,changes);
    if(n<changes) {setOne(bit+7); if(n%2===0) setOne(bit+8); bit++;}
    // Huffman ZRL = 001000000000000. DC is 8 bits, EOB = 000.
    for(const offset of [10,25,40]) setOne(bit+offset);
  }
  if(entropy.includes(255)) throw new Error('Fixture would require byte stuffing');
  return Buffer.concat([header,entropy,Buffer.from([255,217])]);
}
