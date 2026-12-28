import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {openLocalStore} from '../tools/local-store.mjs';
import {createHandler} from '../supabase/functions/_shared/api.mjs';
import {videoIdFrom,sendToBoard} from '../extension-simple/send.js';

const API='https://example.test/functions/v1/board-api';
let store,handler,youtubeDown=false;
before(async()=>{store=await openLocalStore();handler=createHandler({store,authToken:'test-only-token',embed:async()=>Array(384).fill(0.1)});});
after(async()=>store?.db.close());

// YouTube is faked; board requests go to the real API handler on a local database.
async function fetcher(url,options={}) {
  if(url.startsWith(API)) return handler(new Request(url,options));
  if(youtubeDown) throw new Error('offline');
  if(url.includes('/oembed?')) return Response.json({title:'A video',author_name:'Some Creator',author_url:'https://www.youtube.com/@somecreator'});
  if(url.includes('/watch?v=')) return new Response('..."viewCount":"1234567"...');
  return new Response('',{status:404});
}

test('finds the video in every kind of YouTube link',()=>{
  for(const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10','https://youtu.be/dQw4w9WgXcQ','https://m.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ','https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg','https://i.ytimg.com/vi_webp/dQw4w9WgXcQ/maxresdefault.webp'])
    assert.equal(videoIdFrom(url),'dQw4w9WgXcQ',url);
  for(const url of ['https://www.youtube.com/','https://www.youtube.com/@channel','https://example.com/watch?v=dQw4w9WgXcQ','not a url'])
    assert.equal(videoIdFrom(url),null,url);
});

test('one click adds the video untagged, with title, channel and views',async()=>{
  const result=await sendToBoard({url:'https://www.youtube.com/watch?v=video000001',token:'test-only-token',apiBase:API,fetcher});
  assert.equal(result.status,'added');
  const row=await store.get('video000001');
  assert.equal(row.status,'board');
  assert.deepEqual(row.data.tags,[]);
  assert.equal(row.data.title,'A video');assert.equal(row.data.channel,'Some Creator');
  assert.equal(row.data.channelHandle,'@somecreator');assert.equal(row.data.views,'1.2M');
});

test('a second click says it is already there and changes nothing',async()=>{
  const before=(await store.list('board')).length;
  assert.equal((await sendToBoard({url:'https://youtu.be/video000001',token:'test-only-token',apiBase:API,fetcher})).status,'exists');
  assert.equal((await store.list('board')).length,before);
});

test('still saves when YouTube details cannot be fetched',async()=>{
  youtubeDown=true;
  try { assert.equal((await sendToBoard({url:'https://www.youtube.com/watch?v=video000002',token:'test-only-token',apiBase:API,fetcher})).status,'added'); }
  finally { youtubeDown=false; }
  assert.equal((await store.get('video000002')).status,'board');
});

test('asks for the token and saves nothing without a valid one',async()=>{
  const url='https://www.youtube.com/watch?v=video000003';
  assert.equal((await sendToBoard({url,token:'',apiBase:API,fetcher})).status,'no-token');
  assert.equal((await sendToBoard({url,token:'wrong',apiBase:API,fetcher})).status,'bad-token');
  assert.equal((await sendToBoard({url:'https://www.youtube.com/',token:'test-only-token',apiBase:API,fetcher})).status,'not-video');
  assert.equal(await store.get('video000003'),null);
});
