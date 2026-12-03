export function staffAllowed(portal,role){return portal==='admin'?['admin','super_admin'].includes(role):portal==='delivery'&&role==='delivery';}
export function staffDestination(portal,value){
 const base=portal==='admin'?'/admin':'/delivery';
 if(typeof value!=='string'||/[\\\r\n]/.test(value))return base;
 try{const u=new URL(value,'https://local.invalid');if(u.origin!=='https://local.invalid'||u.pathname.endsWith('/login'))return base;if(u.pathname===base||portal==='admin'&&u.pathname.startsWith('/admin/'))return u.pathname+u.search;}catch{}
 return base;
}
