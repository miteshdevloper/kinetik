// One batch per server session. No request body, player data or room data
// goes to the model. Guests can read the batch but cannot trigger a charge.
const events=['opening','six','four','bowled','caught','one','two','three','win','loss']
const prompt=`Write family-friendly, witty, chatpati Indian cricket commentary in conversational Roman Hinglish. Return only a JSON object with keys ${events.join(', ')}. For each key write an array of 3 different punchy calls (4-9 words each) for that event. Numbers mean runs off one ball. Opening is the walk to the crease. No slurs, names, stats, emojis, markup, ads or links. Make it sound like an excited friend.`

export function commentaryBank(key,request=fetch){
  let batch
  async function generate(){
    const res=await request('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(11000),
      headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{
        responseMimeType:'application/json',maxOutputTokens:2048,
      }}),
    })
    if(!res.ok)throw Error('Commentary unavailable')
    const data=await res.json()
    const raw=JSON.parse(data.candidates[0].content.parts[0].text)
    const lines={}
    for(const event of events){
      if(!Array.isArray(raw[event]))continue
      const valid=raw[event].filter(s=>typeof s==='string'&&/^[a-zA-Z0-9 ,!?'.’–-]{5,86}$/.test(s)&&!s.includes(key))
      if(valid.length)lines[event]=valid.slice(0,3)
    }
    return lines
  }
  return host=>{
    if(host&&key&&!batch)batch=generate().catch(()=>({}))
    return batch??Promise.resolve({})
  }
}

// Only speak vetted lines from the server's own bank, never client text.
// Cache failures too, so reconnecting or refreshing cannot run up a bill.
export function voiceBank(key,bank,request=fetch){
  const clips=new Map()
  async function render(event){
    const line=(await bank(false))[event]?.[0]
    if(!line)return null
    const mood=event==='six'||event==='win'?'jubilant, with a rising finish':
      event==='bowled'||event==='caught'||event==='loss'?'surprised with a wry smile':'warm and energetic'
    const text=`You are an Indian sports broadcaster calling a live cricket match in natural Hindi-English Hinglish. Use a realistic conversational Indian accent, ${mood}. Brisk, clear delivery in under three seconds, no music or sound effects. Speak only the following line:\n${line}`
    const res=await request('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-tts-preview:generateContent',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(13000),
      headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({contents:[{parts:[{text}]}],generationConfig:{
        responseModalities:['AUDIO'],
        speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Fenrir'}}},
      }}),
    })
    if(!res.ok)return null
    const data=await res.json()
    const audio=data.candidates?.[0]?.content?.parts?.find(p=>p.inlineData?.mimeType?.startsWith('audio/'))?.inlineData
    if(!audio||!/^audio\/(?:L16|pcm)\b/i.test(audio.mimeType)||typeof audio.data!=='string'||audio.data.length>512000)return null
    const rate=Number(audio.mimeType.match(/rate=(\d+)/i)?.[1]??24000)
    const pcm=Buffer.from(audio.data,'base64')
    if(rate!==24000||!pcm.length||pcm.length%2)return null
    return pcm
  }
  return (event,host)=>{
    if(!key||!events.includes(event))return null
    if(host&&!clips.has(event))clips.set(event,render(event).catch(()=>null))
    return clips.get(event)??null
  }
}
