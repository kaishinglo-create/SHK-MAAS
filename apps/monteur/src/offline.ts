type Job={id:string;userId:string;orderId:string;note:string;minutes:number;error?:string};
const open=()=>new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open('maas-field',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('jobs',{keyPath:'id'});r.result.createObjectStore('cache');};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
async function operation<T>(store:string,mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode),r=fn(tx.objectStore(store));let result:T;
    r.onsuccess=()=>{result=r.result;};tx.oncomplete=()=>{db.close();resolve(result);};
    tx.onerror=()=>{db.close();reject(tx.error);};tx.onabort=()=>{db.close();reject(tx.error);};
  });
}
export const saveOrders=(userId:string,orders:unknown)=>operation('cache','readwrite',s=>s.put(orders,userId));
export const cachedOrders=(userId:string)=>operation('cache','readonly',s=>s.get(userId));
export const clearOrders=(userId:string)=>operation('cache','readwrite',s=>s.delete(userId));
export const enqueue=(job:Job)=>operation('jobs','readwrite',s=>s.put(job));
export const removeJob=(id:string)=>operation('jobs','readwrite',s=>s.delete(id));
export async function jobs(userId:string):Promise<Job[]> {
  const all=await operation<Job[]>('jobs','readonly',s=>s.getAll());return all.filter(j=>j.userId===userId);
}
