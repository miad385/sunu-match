export type Point = [number, number]
export type Rect = { x: number; y: number; w: number; h: number }
export type Geo = { lat: number; lon: number }
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

export function rectCorners({ x, y, w, h }: Rect): Point[] {
  return [[x,y], [x+w,y], [x+w,y+h], [x,y+h]]
}

export function dragRect(r: Rect, dx: number, dy: number, size: Point, resize: boolean): Rect {
  if (resize) return { ...r, w: clamp(r.w+dx,1,size[0]-r.x), h: clamp(r.h+dy,1,size[1]-r.y) }
  return { ...r, x: clamp(r.x+dx,0,size[0]-r.w), y: clamp(r.y+dy,0,size[1]-r.h) }
}

// Les buts restent sur le même bord quand le rectangle change de dimensions.
export function snapGoal(r: Rect, [x,y]: Point): Point {
  const u = clamp((x-r.x)/r.w,0,1), v = clamp((y-r.y)/r.h,0,1)
  const candidates: Point[] = [[0,v],[1,v],[u,0],[u,1]]
  const distance = ([a,b]: Point) => Math.hypot(r.x+a*r.w-x,r.y+b*r.h-y)
  return candidates.reduce((best,p) => distance(p)<distance(best) ? p : best)
}

export function goalPoint(r: Rect, [u,v]: Point): Point {
  return [r.x+u*r.w,r.y+v*r.h]
}

export function pixelToMetres(pixel: Point, bounds: {left:number;top:number;width:number;height:number}, size: Point): Point {
  return [(pixel[0]-bounds.left)*size[0]/bounds.width, (pixel[1]-bounds.top)*size[1]/bounds.height]
}

export function distanceM(a: Geo,b: Geo): number {
  const rad = Math.PI/180
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2
  return 6371000*2*Math.asin(Math.sqrt(Math.min(h,1)))
}

export function nearestVenue<T extends {lat:number|null;lon:number|null}>(position: Geo, venues:T[]): T | undefined {
  let closest: T | undefined
  let best = 300
  for (const venue of venues) {
    if (venue.lat === null || venue.lon === null) continue
    const d = distanceM(position,{lat:venue.lat, lon:venue.lon})
    if (d<best) { best=d; closest=venue }
  }
  return closest
}

export function locateVenue(): Promise<Geo> {
  return new Promise((resolve,reject) => {
    if (!navigator.geolocation) { reject(new Error('GPS indisponible')); return }
    navigator.geolocation.getCurrentPosition(p => resolve({lat:p.coords.latitude,lon:p.coords.longitude}),reject,
      {enableHighAccuracy:true,timeout:8000,maximumAge:0})
  })
}

