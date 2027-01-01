export async function download(model,label){
  const total={"room.sog": 21345461, "ultra.gsh3": 13969123, "high.gsh3": 12092329, "web.gsh3": 10133400, "compact.gsh3": 8406073}[model]
  let loaded=0,parts=[]
  for(let n=0;n<3;n++){
    const abort=new AbortController()
    let timer
    function progress(){
      clearTimeout(timer)
      timer=setTimeout(()=>abort.abort(),20000)
      label.textContent=(n?'Повтор '+n+' · ':'')+model+' · '+Math.floor(loaded*100/total)+'% · '+(loaded/1e6).toFixed(1)+' / '+(total/1e6).toFixed(1)+' МБ'
    }
    try{
      progress()
      const response=await fetch(model+(n?'?retry='+n:''),{signal:abort.signal,headers:loaded?{Range:'bytes='+loaded+'-'}:{}})
      if(!response.ok)throw Error('HTTP '+response.status)
      if(response.status===200){loaded=0;parts=[]}
      else if(!response.headers.get('Content-Range')?.startsWith('bytes '+loaded+'-'))throw Error('Ошибка дозагрузки')
      if(response.body?.getReader){
        const reader=response.body.getReader()
        for(;;){
          const {value,done}=await reader.read()
          if(done)break
          parts.push(value);loaded+=value.byteLength;progress()
        }
      }else{
        const data=await response.blob()
        parts.push(data);loaded+=data.size
      }
      if(loaded!==total)throw Error('Неполная загрузка')
      return new Blob(parts,{type:'application/octet-stream'})
    }catch(err){
      if(n===2)throw Error(model+' · '+err.message)
      if(loaded>=total){loaded=0;parts=[]}
    }finally{clearTimeout(timer)}
  }
}

