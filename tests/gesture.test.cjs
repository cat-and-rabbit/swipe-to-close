const test=require('node:test');
const assert=require('node:assert/strict');
const {BackGesture,backCommand}=require('../gesture.js');
const feed=(samples)=>{const g=new BackGesture();let early=false;samples.forEach((s,i)=>{early=g.add({x:s[0],y:s[1]||0,time:i*20,blocked:s[2]||false})||early;});return {g,early};};
test('backward pixel input qualifies without a click',()=>{assert.equal(feed([[-30],[-70],[-100]]).g.qualifies(),true);});
test('vertical, forward, diagonal, tiny, or single-event movement never closes',()=>{
  for(const s of [[[0,100],[0,100],[0,100]],[[100],[100],[100]],[[-80,80],[-80,80],[-80,80]],[[-5],[-5],[-5]],[[-900]]]) assert.equal(feed(s).g.qualifies(),false);
});
test('reversing a pending swipe cancels it for the entire gesture',()=>{assert.equal(feed([[-100],[-100],[-100],[15],[-100]]).g.qualifies(),false);});
test('scrollable content or modifier blocks the entire gesture',()=>{assert.equal(feed([[-80,0,true],[-100],[-100]]).g.qualifies(),false);});
test('deceleration allows an early close before the momentum tail ends',()=>{
  assert.equal(feed([[-2],[-16],[-30],[-66],[-174],[-348],[-426],[-412],[-394],[-374],[-352],[-336]]).early,true);
});
test('reset permits a new gesture after rejected input',()=>{const {g}=feed([[50],[100]]);g.reset();for(let i=0;i<4;i++)g.add({x:-60,y:0,time:i*20});assert.equal(g.qualifies(),true);});
test('macOS back shortcuts and the mouse back button are recognized',()=>{
  assert.equal(backCommand({type:'keydown',key:'ArrowLeft',metaKey:true}),'keyboard');
  assert.equal(backCommand({type:'mouseup',button:3}),'mouse');
});
test('other keys, extra modifiers, repeats and editable focus are ignored',()=>{
  for(const e of [{key:'['},{key:'[',ctrlKey:true},{key:'[',metaKey:true,shiftKey:true},{key:'[',metaKey:true,altKey:true},
    {key:'ArrowLeft',altKey:true},{key:'Backspace',metaKey:true},{key:']',metaKey:true},{key:'ArrowLeft',metaKey:true,repeat:true},{key:'ArrowLeft',metaKey:true,shiftKey:true},{key:'[',metaKey:true}])
    assert.equal(backCommand({type:'keydown',...e}),null);
  assert.equal(backCommand({type:'keydown',key:'ArrowLeft',metaKey:true},true),null);
  assert.equal(backCommand({type:'keydown',key:'ArrowLeft',metaKey:true,repeat:false},true),null);
  for(const button of [0,1,2,4])assert.equal(backCommand({type:'mouseup',button}),null);
});
