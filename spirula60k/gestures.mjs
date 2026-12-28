// Distances in metres, timestamps in ms. A tracked open hand must arm each jump.
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
export function gestures(aim,grid,free){
  let key=null,last=null,armedAt=0,lockedAt=null,cooldown=0
  function cancel(){key=last=lockedAt=null}
  function tick(hands,now){
    if(now<cooldown)return
    const usable=hands.filter(({p})=>p[4]&&p[6]&&p[7]&&p[9])
    const selected=usable.find(h=>h.key===key)
    if(key!==null&&!selected){cancel();return}
    const finger=({p})=>{
      const a=p[6],b=p[9],len=dist(a,b)
      if(len<.042||b.z-a.z>-.12*len)return null
      if(dist(a,p[7])+dist(p[7],b)>len*1.11)return null
      return {x:(b.x-a.x)/len,y:(b.y-a.y)/len,z:(b.z-a.z)/len}
    }
    const hand=selected||usable.find(h=>dist(h.p[4],h.p[9])>.038&&finger(h))
    if(!hand)return
    const o=hand.p[9],gap=dist(hand.p[4],o)
    if(key===null){key=hand.key;armedAt=now}
    if(gap<.035&&last){
      lockedAt??=now
      if(now-lockedAt>750){cancel();return}
      if(gap<.023){
        const jump=last.ok&&lockedAt-armedAt>=100?last:null
        cancel();cooldown=now+450
        return jump?{jump}:null
      }
      return {o,p:last}
    }
    lockedAt=null
    const dir=finger(hand)
    if(!dir){cancel();return}
    const p=aim(grid,o,dir)
    if(last&&Math.abs(last.z-.025)<.001&&Math.abs(p.z-.025)<.001&&dist(last,p)<.65){
      p.x=last.x*.64+p.x*.36;p.y=last.y*.64+p.y*.36
      p.ok=free(grid,p.x,p.y)
    }
    last=p
    return {o,p}
  }
  return {tick,cancel}
}
