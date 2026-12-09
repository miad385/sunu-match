import asyncio, subprocess, os
from playwright.async_api import async_playwright
FPS = 30
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width':1920,'height':1080})
        await pg.goto('file:///home/claude/video7d/explainer.html'); await pg.wait_for_timeout(500)
        scenes = await pg.evaluate('window.SCENES')
        for i, (name, a, bnd) in enumerate(scenes):
            tmp = f'scene{i}.part.mp4'
            ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','image2pipe','-framerate',str(FPS),'-c:v','mjpeg','-i','-',
                                   '-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-r',str(FPS),'-f','mp4',tmp], stdin=subprocess.PIPE)
            n = int(round((bnd - a) * FPS))
            for k in range(n):
                await pg.evaluate(f'window.render({a + k / FPS})')
                ff.stdin.write(await pg.screenshot(type='jpeg', quality=92))
            ff.stdin.close(); ff.wait()
            assert ff.returncode == 0, name
            os.replace(tmp, f'scene{i}.mp4'); print('ok', name, flush=True)
        await b.close()
asyncio.run(main())
