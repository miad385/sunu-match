import { describe, expect, test, vi } from 'vitest'
import { dragRect, goalPoint, nearestVenue, pixelToMetres, snapGoal } from '../src/lib/venueMap'
import { captureSensors } from '../src/lib/captureSensors'

describe('Schéma en mètres',()=>{
  test('toucher au pixel du centre et déplacement borné',()=>{
    expect(pixelToMetres([120,230],{left:20,top:30,width:200,height:400},[50,100])).toEqual([25,50])
    expect(dragRect({x:0,y:4,w:20,h:30},80,-10,[50,100],false)).toEqual({x:30,y:0,w:20,h:30})
  })
  test('redimensionnement et but aimanté au bord le plus proche',()=>{
    const rect=dragRect({x:5,y:4,w:20,h:30},90,10,[50,100],true)
    expect(rect).toEqual({x:5,y:4,w:45,h:40})
    expect(goalPoint(rect,snapGoal(rect,[48,11]))).toEqual([50,11])
  })
  test('propose seulement le complexe le plus proche à moins de 300 m',()=>{
    const here={lat:14.7,lon:-17.45}
    const near={lat:14.701,lon:-17.45}, far={lat:14.704,lon:-17.45}
    expect(nearestVenue(here,[far,near])).toBe(near)
    expect(nearestVenue(here,[{lat:null,lon:null},far])).toBeUndefined()
  })
})

describe('Capteurs facultatifs',()=>{
  test('les deux refus laissent le cycle de captation démarrer et finir',async()=>{
    const target=new EventTarget() as Window
    const locate=vi.fn().mockRejectedValue(new Error('refus'))
    const capture=captureSensors(target,{requestPermission:async()=>'denied'},locate)
    capture.start()
    await Promise.resolve()
    expect(capture.stop()).toBeNull()
    expect(locate).toHaveBeenCalledTimes(1)
  })
  test('horodate à partir de la captation et borne la fréquence',async()=>{
    let now=1000
    const target=new EventTarget() as Window
    const capture=captureSensors(target,{},async()=>({lat:14.712345,lon:-17.456789}),()=>now)
    await Promise.resolve()
    const sample=Object.assign(new Event('deviceorientation'),{alpha:30,beta:12,gamma:0,absolute:false})
    target.dispatchEvent(sample)
    capture.start()
    target.dispatchEvent(sample)
    now+=2;target.dispatchEvent(sample)
    now+=32;target.dispatchEvent(sample)
    const result=capture.stop()
    expect(result?.orientation.map(s=>s.t_ms)).toEqual([0,34])
    expect(result?.gps).toEqual({lat:14.712,lon:-17.457})
  })
})

