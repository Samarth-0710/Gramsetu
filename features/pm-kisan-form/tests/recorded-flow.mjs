// Arguments: three synthetic WAVs saying "English", a district, and "confirm".
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const clips=await Promise.all(process.argv.slice(2).map(async path=>(await readFile(path)).toString('base64')));
if(clips.length!==3) throw Error('Pass language, answer and confirmation WAV paths.');
const browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page=await browser.newPage();
  await page.addInitScript(clips=>{
    // Supply audio at the microphone boundary. Prompt playback, VAD, ASR, commands
    // and application state are the production implementations.
    navigator.mediaDevices.getUserMedia=async()=>{
      const clip=clips.shift();
      if(!clip) throw Error('End of synthetic recording');
      const context=new AudioContext();
      await context.resume();
      const source=context.createBufferSource();
      source.buffer=await context.decodeAudioData(Uint8Array.from(atob(clip),c=>c.charCodeAt(0)).buffer);
      const output=context.createMediaStreamDestination();
      source.connect(output);
      source.start(context.currentTime+.4);
      const track=output.stream.getTracks()[0],stop=track.stop.bind(track);
      track.stop=()=>{stop();context.close();};
      return output.stream;
    };
  },clips);
  await page.goto('http://127.0.0.1:5173/');
  await page.locator('#upload-form').setInputFiles('registration form.pdf');
  await page.locator('.blank.selected[data-field=district]').waitFor({timeout:45000});
  await page.locator('.transcript').waitFor({timeout:45000});
  console.log('Recorded district',await page.locator('.transcript').textContent());
  await page.locator('.blank.selected[data-field=subdivision]').waitFor({timeout:45000});
  console.log('Local recognition confirmed the answer and advanced to Sub-division.');
} finally {await browser.close();}
