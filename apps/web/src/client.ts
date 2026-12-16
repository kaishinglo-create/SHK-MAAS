export async function api(path:string, body?:unknown, method?:string):Promise<any> {
  const token=sessionStorage.getItem('maas_token');
  const response=await fetch((import.meta.env.VITE_API_URL || '/api')+path,{
    method:method || (body===undefined?'GET':'POST'),
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const result=await response.json().catch(()=>({error:'Ungültige API-Antwort'}));
  if(!response.ok) throw new Error(result.error||'HTTP '+response.status);
  return result;
}
