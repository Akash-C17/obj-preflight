// Pip, a small survey robot. All parts are generated from closed rings.
function sampleRobot() {
  const v=[], f=[], colors=[];
  const {sin,cos,PI}=Math, tau=2*PI;
  const ink=0x0d1924, panel=0x263748, steel=0x5a7184, rim=0x95a9b7;
  const orange=0xff691b, amber=0xff9036, rust=0xb34018;
  const white=0xfff4dc, cool=0xd2dfe2, aqua=0x43ffed;
  // Compose right-handed local frames for the different joints.
  let transform=(x,y,z)=>[x,y-2.25,z];
  function joint(x,y,z,turn,tilt,draw) {
    const parent=transform;
    transform=(a,b,c)=>{
      const u=cos(tilt)*a-sin(tilt)*b;
      return parent(x+u*cos(turn)+c*sin(turn),y+a*sin(tilt)+b*cos(tilt),z+c*cos(turn)-u*sin(turn));
    };
    draw();
    transform=parent;
  }
  // The same loft makes filleted body shells, gaskets, lights and bearings.
  function part(x,y,z,w,h,d,r,b,color,axis='z',n=3,k=2) {
    const round=w===h && r===w/2;
    const len=4*(round?n:n+1);
    let prev;
    function add(a,u,t) {
      if(axis==='x') v.push(transform(x+t,y+u,z-a));
      else if(axis==='y') v.push(transform(x+a,y+t,z-u));
      else v.push(transform(x+a,y+u,z+t));
      return v.length-1;
    }
    function tri(i,j,l){f.push([i,j,l]);colors.push(color)}
    for(let side of [-1,1]) {
      for(let j=0;j<=k;j++){
        const angle=PI/2*(side<0?1-j/k:j/k);
        const t=side*(d/2-b+b*sin(angle)), rad=r-b*(1-cos(angle));
        const start=v.length;
        for(let q=0;q<4;q++){
          const cx=(q===1||q===2?-1:1)*(w/2-r), cy=(q>=2?-1:1)*(h/2-r);
          for(let i=0;i<(round?n:n+1);i++){
            const a=(q+i/n)*PI/2;
            add(cx+rad*cos(a),cy+rad*sin(a),t);
          }
        }
        const cap=prev==null || (side===1 && j===k)?add(0,0,t):null;
        for(let i=0;i<len;i++){
          const l=(i+1)%len;
          if(prev!=null) {
            tri(prev+i,prev+l,start+i);
            tri(start+i,prev+l,start+l);
          }
          if(cap!=null) {
            if(side<0) tri(cap,start+l,start+i);
            else tri(cap,start+i,start+l);
          }
        }
        prev=start;
      }
    }
  }
  function disc(x,y,z,r,d,c,a='z',n=4) {
    part(x,y,z,2*r,2*r,d,r,Math.min(r*.31,d*.32),c,a,n,1);
  }

  // Helmet, visor gasket and two luminous eye displays.
  joint(0,3.36,0,.078,-.047,()=>{
    part(0,0,0,2.91,2.12,2.05,.69,.61,orange,'z',6,4);
    part(0,-.025,.796,2.57,1.76,.53,.60,.245,rust,'z',5,3);
    part(0,-.025,.878,2.51,1.70,.47,.57,.218,white,'z',5,3);
    part(0,-.025,.962,2.39,1.58,.397,.518,.18,panel,'z',5,3);
    part(0,-.025,1.036,2.30,1.49,.338,.49,.153,0x081523,'z',6,3);
    for(const s of [-1,1]) {
      part(s*.46,.006,1.196,.258,.665,.051,.119,.022,0x086d7d);
      part(s*.46,.01,1.222,.193,.60,.037,.094,.016,aqua);
      part(s*.46,.195,1.24,.114,.16,.012,.055,.005,0xd8fffa,'z',2,1);
      for(let j=0;j<3;j++) part(s*(.595+j*.078),-.403,1.204,.045,.076,.016,.017,.007,amber,'z',1,1);
      // Earcup hardware with two-tone hub and radial fasteners.
      disc(s*1.41,-.028,-.03,.617,.22,ink,'x',6);
      disc(s*1.507,-.028,-.03,.54,.262,white,'x',6);
      disc(s*1.637,-.028,-.03,.39,.073,panel,'x',5);
      disc(s*1.675,-.028,-.03,.305,.077,orange,'x',5);
      for(let i=0;i<3;i++) part(s*1.714,-.028+(i-1)*.116,-.03,.32,.054,.027,.021,.01,ink,'x',1,1);
      for(let q=0;q<4;q++) disc(s*1.636,-.028+.325*(q<2?1:-1),-.03+.325*(q%2?1:-1),.032,.015,steel,'x',2);
    }
    // Antenna on a rubber-mounted stalk.
    joint(-.89,.915,-.136,0,.203,()=>{
      disc(0,.025,0,.2,.19,panel,'y');
      disc(0,.133,0,.132,.098,steel,'y');
      disc(0,.38,0,.048,.433,ink,'y',3);
      disc(0,.548,0,.072,.105,amber,'y',3);
      part(0,.687,0,.291,.291,.297,.1455,.142,orange,'y',4,3);
    });
    // Rear shell and recessed service vents.
    part(0,0,-1.018,1.65,.86,.09,.24,.038,rust);
    part(0,0,-1.056,1.54,.76,.059,.203,.026,orange);
    for(let i=-1;i<=1;i++) part(0,i*.154,-1.085,.88,.072,.024,.028,.01,ink,'z',2,1);
  });

  // Torso, battery pack and instrument cluster.
  disc(0,2.252,0,.51,.298,panel,'y',5);
  disc(0,2.194,0,.534,.082,rim,'y',5);
  part(0,1.617,-.544,1.38,1.10,.626,.203,.165,panel);
  part(0,1.684,-.779,1.24,.883,.304,.202,.121,orange);
  part(0,.996,0,1.52,.47,.895,.18,.132,ink);
  part(0,1.205,0,1.658,.252,1.011,.11,.092,orange);
  part(0,1.682,0,1.782,1.059,1.278,.311,.261,white,'z',4,3);
  part(0,1.694,.617,1.067,.637,.138,.139,.058,cool);
  part(0,1.713,.685,.951,.528,.097,.105,.034,panel);
  part(-.146,1.733,.741,.49,.222,.044,.06,.018,ink);
  for(let i=0;i<4;i++) part(-.306+i*.105,1.733,.765,.061,.141,.017,.015,.006,i<3?aqua:steel,'z',1,1);
  disc(.267,1.73,.746,.121,.064,ink);
  disc(.267,1.73,.794,.088,.06,orange);
  for(const s of [-1,1]) {
    // Shoulder servos and gloves hang from tilted local frames.
    joint(s*1.023,1.932,0,s*.105,s*.18,()=>{
      disc(0,0,0,.336,.495,panel,'x');
      part(s*.132,.018,0,.74,.735,.434,.352,.17,orange,'x',4);
      disc(s*.342,.02,0,.218,.069,rust,'x');
      disc(s*.387,.02,0,.148,.05,white,'x');
      disc(s*.131,-.369,.025,.247,.364,steel,'y');
      part(s*.129,-.613,.059,.596,.63,.641,.195,.152,white);
      disc(s*.124,-.871,.064,.303,.122,orange,'y');
      disc(s*.124,-.979,.071,.229,.168,ink,'y');
      part(s*.122,-1.17,.112,.544,.446,.519,.177,.143,panel);
      part(-s*.095,-1.119,.278,.196,.264,.213,.078,.056,steel,'z',2);
      for(let k=-1;k<=1;k++) part(s*.143+k*.139,-1.23,.344,.12,.193,.092,.05,.034,steel,'z',2,1);
    });
    joint(s*.497,0,0,s*.128,0,()=>{
      disc(0,.745,0,.335,.494,steel,'y');
      disc(0,.624,0,.385,.144,panel,'y');
      part(0,.148,.146,.924,.288,1.25,.132,.099,ink);
      part(0,.395,.14,.885,.492,1.146,.195,.164,orange);
      part(0,.325,.577,.857,.333,.383,.132,.117,white);
      part(0,.395,.769,.295,.058,.036,.024,.014,steel,'z',1,1);
    });
  }
  return {v,f,colors};
}
