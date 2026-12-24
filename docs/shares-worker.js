'use strict'
// No cache of registrations, jobs or responses. All API traffic stays network-only.
self.addEventListener('fetch',event=>{
  const r=event.request
  if(r.method!=='GET'||r.mode!=='navigate'||new URL(r.url).pathname!=='/')return
  event.respondWith(fetch(r).catch(()=>new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="refresh" content="30"><title>ShareS</title><h1>ShareS</h1><p>네트워크 연결을 기다리는 중입니다. 30초 뒤에 다시 시도합니다.</p><p>Waiting for a connection. Retrying in 30 seconds.</p><a href="/">다시 연결 · Retry</a></html>',
    {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}})))
})
