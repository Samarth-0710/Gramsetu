// Pass a mono PCM WAV of a synthetic answer; Chrome loops it as a test microphone.
import {chromium} from 'playwright';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const url='http://127.0.0.1:5173';
async function run(args,task){
  const browser=await chromium.launch({channel:'chrome',args});
  try {
    const context=await browser.newContext({permissions:['microphone']});
    const page=await context.newPage();
    await page.goto(url);
    await task(page);
  } finally {await browser.close();}
}
await run([],async page=>{
  console.log('Physical microphone probe',await page.evaluate(async()=>{
    const start=performance.now();
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const opened=performance.now()-start;
      const ctx=new AudioContext();
      try {
        await ctx.resume();
        const analyser=ctx.createAnalyser();
        ctx.createMediaStreamSource(stream).connect(analyser);
        await new Promise(resolve=>setTimeout(resolve,350));
        const samples=new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        return {openedMs:Math.round(opened),signalPresent:samples.some(s=>Math.abs(s)>0.009)};
      } finally {stream.getTracks().forEach(t=>t.stop());await ctx.close();}
    } catch(error){return error.name;}
  }));
});
await run(['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+resolve(process.argv[2])],async page=>{
  await page.locator('#upload-form').setInputFiles('registration form.pdf');
  await page.getByRole('button',{name:'English',exact:true}).click();
  const results=[];
  for(let i=0;i<3;i++){
    await page.getByRole('button',{name:'Listen / Retry'}).click();
    await page.waitForFunction(n=>performance.getEntriesByName('gramsetu:end-to-text').length>n,i,{timeout:45000});
    const ms=await page.evaluate(()=>performance.getEntriesByName('gramsetu:end-to-text').at(-1).duration);
    const provisional=await page.locator('.blank.selected').textContent();
    assert.ok(provisional);
    results.push({ms:Math.round(ms),provisional});
  }
  console.log('Recorded synthetic input through the browser',results);
});
