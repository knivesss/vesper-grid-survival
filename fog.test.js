'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const Fog=require('./fog.js');

test('overlapping vision survives power loss and remembers only discovered cells',()=>{
  const fog=Fog.vision({core:2,0:2});
  const core={kind:'core',x:0,y:0}, tower={kind:0,x:3.5,y:0};
  fog.update([core,tower],0);
  assert.equal(fog.state(5,0),2);
  assert.equal(fog.state(6,2),0);
  fog.update([core,{...tower,offline:true}],100);
  assert.equal(fog.state(5,0),2);
  fog.update([core],200);
  assert.equal(fog.state(2,0),2);
  assert.equal(fog.state(5,0),1);
  assert.equal(fog.state(6,4),0);
  fog.update([core,tower],300);
  assert.equal(fog.state(5,0),2);
});

test('tower vision doubles its area and expands after a range upgrade',()=>{
  const fog=Fog.vision();
  const gatling={kind:0,x:0,y:0}, lance={kind:13,x:100.5,y:0};
  fog.update([gatling,lance],0);
  assert.equal(fog.state(6,3),2);
  assert.equal(fog.state(9,0),2);
  assert.equal(fog.state(10,0),0);
  assert.equal(fog.state(119,0),2);
  assert.equal(fog.state(120,0),0);
  fog.update([{...gatling,path:'B',offline:true},lance],100);
  fog.advance(700);
  assert.equal(fog.state(12,0),2);
  assert.equal(fog.state(13,0),0);
});

test('core, relay, CPU, and capacitor reveal twice their previous area',()=>{
  const fog=Fog.vision({core:2,relay:2,cpu:2,capacitor:2});
  const buildings=[
    {kind:'core',x:0,y:0},
    {kind:'relay',x:10,y:0},
    {kind:'cpu',x:20,y:0},
    {kind:'capacitor',x:30,y:0}
  ];
  fog.update(buildings,0);
  for(const building of buildings) {
    assert.equal(fog.state(building.x+2,1),2);
    assert.equal(fog.state(building.x+3,0),0);
  }
});

test('new vision sweeps outwards and stops when the source disappears',()=>{
  const fog=Fog.vision({relay:4});
  const relay={kind:'relay',x:-10,y:-2};
  fog.update([],0);
  fog.update([relay],100);
  assert.equal(fog.state(-10,-2),2);
  assert.equal(fog.state(-16,-2),0);
  fog.update([{...relay,offline:true}],300);
  fog.advance(400);
  assert.equal(fog.state(-12,-2),2);
  assert.equal(fog.state(-16,-2),0);
  fog.update([],410);
  fog.advance(1000);
  assert.equal(fog.state(-12,-2),1);
  assert.equal(fog.state(-16,-2),0);
});
