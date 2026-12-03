import {supportThread} from '../services/support.js';
import {delivery,serveProof} from './delivery.js';
import {addresses,saveAddress,removeAddress} from '../services/addresses.js';
import {syncPromoNotifications} from '../services/order-events.js';
import {productOptions} from '../services/product-options.js';
import {config} from '../config.js';
import {Router} from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {rateLimit} from 'express-rate-limit';
import {rows,transaction,json} from '../database/connection.js';
import {auth} from '../middleware/security.js';
import {email,text,requireValue,shipping,HttpError} from '../validators.js';
import {listProducts,getProduct,product} from '../services/catalog.js';
import {manifest,quote,fees,ownedBuild} from '../services/builds.js';
import {getCart,addCart,updateCart,lockCart} from '../services/cart.js';
import {checkout,orderDetails,deliveryFees,cancelOrder} from '../services/orders.js';
import {admin} from './admin.js';
import {getPromotion,getOffers,activePromotion,visibleCampaign,HOLIDAY_EDITIONS} from '../services/promotions.js';
export const api=Router();
api.use('/admin',admin);api.use('/delivery',delivery);api.get('/orders/:id/proof',auth,serveProof);
api.get('/promotion',async(req,res)=>{res.set('Cache-Control','no-store');const c=await getOffers(req.session.userId);res.json(activePromotion(c.first)&&(!req.session.userId||c.eligible)?c.first:null);});
const limit=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many attempts. Please try again in 15 minutes.'}});
const publicUser=u=>u?{id:u.id,first_name:u.first_name,last_name:u.last_name,email:u.email,role:u.role}:null;
async function signIn(req,id){await new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));req.session.userId=id;req.session.csrf=crypto.randomBytes(24).toString('hex');await new Promise((resolve,reject)=>req.session.save(e=>e?reject(e):resolve()));}
api.get('/auth/session',async(req,res)=>{const u=req.session.userId?(await rows('SELECT id,first_name,last_name,email,role FROM users WHERE id=? AND is_active=1',[req.session.userId]))[0]:null;res.json({user:publicUser(u),csrf:req.session.csrf,brand:config.appName});});
api.post('/auth/register',limit,async(req,res)=>{
 const b=req.body,first=text(b.first_name,'first_name',1,50),last=text(b.last_name,'last_name',1,50),mail=email(b.email);
 requireValue(typeof b.password==='string'&&b.password.length>=10,'Use at least 10 characters.',{password:'Use at least 10 characters.'});requireValue(b.password.length<=72,'Password is too long.',{password:'Use no more than 72 characters.'});requireValue(b.password===b.confirm_password,'Passwords do not match.',{confirm_password:'Passwords must match.'});requireValue(b.agree===true,'Accept the Terms and Privacy Policy.',{agree:'Agreement is required.'});
 requireValue(Buffer.byteLength(b.password,'utf8')<=72&&/[a-zA-Z]/.test(b.password)&&/[^a-zA-Z]/.test(b.password)&&!/(.)\1{4}/.test(b.password),'Use letters plus a number or symbol, without repeated runs. Maximum 72 UTF-8 bytes.',{password:'Use a strong passphrase with letters and a number or symbol.'});
 const hash=await bcrypt.hash(b.password,12);let id;try{const result=await rows('INSERT INTO users(first_name,last_name,email,password_hash) VALUES(?,?,?,?)',[first,last,mail,hash]);id=result.insertId;}catch(e){if(e.code==='ER_DUP_ENTRY')throw new HttpError(409,'This email cannot be registered. Try signing in.',{email:'This email cannot be registered.'});throw e;}
 await signIn(req,id);res.status(201).json({ok:true});
});
api.post('/auth/login',limit,async(req,res)=>{const mail=email(req.body.email);requireValue(typeof req.body.password==='string'&&req.body.password.length<=200,'Email or password is incorrect.');const u=(await rows('SELECT * FROM users WHERE email=? AND is_active=1',[mail]))[0];const hash=u?.password_hash||'$2b$12$5Bv9W6yqOO.f2HFq8OcDp.vVK39G6EVKnZc/Hb69O4JEp3tZGxGgy';const valid=await bcrypt.compare(req.body.password,hash);if(!u||!valid)throw new HttpError(401,'Email or password is incorrect.');await signIn(req,u.id);res.json({ok:true});});
api.post('/auth/logout',auth,async(req,res)=>{await new Promise((resolve,reject)=>req.session.destroy(e=>e?reject(e):resolve()));res.clearCookie(config.cookieName,{path:'/',httpOnly:true,sameSite:'lax',secure:config.production}).json({ok:true});});
api.get('/products',async(req,res)=>res.set('Cache-Control','no-store').json(await listProducts(req.query,req.session.userId)));
api.get('/products/:slug',async(req,res)=>res.set('Cache-Control','no-store').json(await getProduct(req.params.slug,req.session.userId)));
api.get('/categories',async(req,res)=>res.json(await rows('SELECT * FROM product_categories')));
api.get('/compatibility',async(req,res)=>res.json({manifest,fees,deliveryFees,components:(await rows('SELECT * FROM products WHERE option_field IS NOT NULL AND is_active=1')).map(product)}));
api.get('/cart',auth,async(req,res)=>res.json(await getCart(req.user.id)));
api.post('/cart/items',auth,async(req,res)=>res.status(201).json(await addCart(req.user.id,req.body)));
api.patch('/cart/items/:id',auth,async(req,res)=>res.json(await updateCart(req.user.id,req.params.id,req.body.quantity)));
api.patch('/cart/items/:id/build',auth,async(req,res)=>{await transaction(async db=>{const cart=await lockCart(req.user.id,db);const item=(await rows('SELECT * FROM cart_items WHERE id=? AND cart_id=? AND product_id IS NULL',[req.params.id,cart],db))[0];if(!item)throw new HttpError(404,'Custom cart item not found.');const q=await quote(req.body.configuration,db,req.user.id);await rows('UPDATE cart_items SET name=?,configuration=?,snapshot=? WHERE id=? AND cart_id=?',[text(req.body.name,'name',1,50),JSON.stringify(q.configuration),JSON.stringify(q),item.id,cart],db);const c=await getCart(req.user.id,db),demand=new Map();for(const line of c.items){requireValue(line.available,'A component is unavailable.');for(const component of line.snapshot.components){const n=(demand.get(component.productId)||0)+component.quantity*line.quantity;requireValue(n<=component.stock,'Not enough stock for '+component.name);demand.set(component.productId,n);}}});res.json(await getCart(req.user.id));});
api.delete('/cart/items/:id',auth,async(req,res)=>res.json(await updateCart(req.user.id,req.params.id,null)));
api.delete('/cart',auth,async(req,res)=>{await transaction(async db=>{const id=await lockCart(req.user.id,db);await rows('DELETE FROM cart_items WHERE cart_id=?',[id],db);});res.json(await getCart(req.user.id));});
api.post('/builds/quote',auth,async(req,res)=>res.json(await quote(req.body.configuration,undefined,req.user.id)));
api.get('/builds',auth,async(req,res)=>res.json(await Promise.all((await rows('SELECT id FROM custom_builds WHERE user_id=? ORDER BY updated_at DESC',[req.user.id])).map(b=>ownedBuild(b.id,req.user.id)))));
api.post('/builds',auth,async(req,res)=>{const name=text(req.body.name,'name',1,50),q=await quote(req.body.configuration,undefined,req.user.id);const r=await rows('INSERT INTO custom_builds(user_id,name,configuration,snapshot,price_cents,compatibility_version) VALUES(?,?,?,?,?,?)',[req.user.id,name,JSON.stringify(q.configuration),JSON.stringify(q),q.price_cents,q.compatibilityVersion]);res.status(201).json(await ownedBuild(r.insertId,req.user.id));});
api.get('/builds/:id',auth,async(req,res)=>res.json(await ownedBuild(req.params.id,req.user.id)));
api.patch('/builds/:id',auth,async(req,res)=>{await ownedBuild(req.params.id,req.user.id);const name=text(req.body.name,'name',1,50),q=await quote(req.body.configuration,undefined,req.user.id);await rows('UPDATE custom_builds SET name=?,configuration=?,snapshot=?,price_cents=?,compatibility_version=? WHERE id=? AND user_id=?',[name,JSON.stringify(q.configuration),JSON.stringify(q),q.price_cents,q.compatibilityVersion,req.params.id,req.user.id]);res.json(await ownedBuild(req.params.id,req.user.id));});
api.delete('/builds/:id',auth,async(req,res)=>{await ownedBuild(req.params.id,req.user.id);await rows('DELETE FROM custom_builds WHERE id=? AND user_id=?',[req.params.id,req.user.id]);res.json({ok:true});});
api.post('/builds/:id/duplicate',auth,async(req,res)=>{const b=await ownedBuild(req.params.id,req.user.id),q=await quote(b.configuration,undefined,req.user.id);const r=await rows('INSERT INTO custom_builds(user_id,name,configuration,snapshot,price_cents,compatibility_version) VALUES(?,?,?,?,?,?)',[req.user.id,(b.name.slice(0,45)+' copy'),JSON.stringify(q.configuration),JSON.stringify(q),q.price_cents,q.compatibilityVersion]);res.status(201).json(await ownedBuild(r.insertId,req.user.id));});
api.post('/builds/:id/add-to-cart',auth,async(req,res)=>{const b=await ownedBuild(req.params.id,req.user.id);res.status(201).json(await addCart(req.user.id,{name:b.name,configuration:b.configuration,quantity:req.body.quantity||1}));});
api.post('/checkout',auth,async(req,res)=>res.status(201).json({orderNumber:await checkout(req.user.id,req.body)}));
api.get('/orders',auth,async(req,res)=>res.set('Cache-Control','private, no-store').json(await rows('SELECT o.*,p.status payment_status,(SELECT SUM(quantity) FROM order_items WHERE order_id=o.id) item_count FROM orders o JOIN payments p ON p.order_id=o.id WHERE user_id=? ORDER BY o.created_at DESC',[req.user.id])));
api.post('/orders/:number/cancel',auth,async(req,res)=>{await cancelOrder(req.params.number,req.user.id,req.body);res.json({ok:true});});
api.get('/orders/:number',auth,async(req,res)=>res.set('Cache-Control','private, no-store').json(await orderDetails(req.params.number,req.user.id)));
api.get('/account',auth,async(req,res)=>res.set('Cache-Control','private, no-store').json({...req.user,addresses:await addresses(req.user.id)}));
api.patch('/account',auth,async(req,res)=>{const b=req.body;const first=text(b.first_name,'first_name',1,50),last=text(b.last_name,'last_name',1,50),mail=email(b.email);const phone=typeof b.phone==='string'?text(b.phone,'phone',0,50):'';requireValue(/^[0-9+ ()-]{7,50}$/.test(phone),'Enter a valid phone number.',{phone:'Phone number is required.'});try{await rows('UPDATE users SET first_name=?,last_name=?,email=?,phone=? WHERE id=?',[first,last,mail,phone,req.user.id]);}catch(e){if(e.code==='ER_DUP_ENTRY')throw new HttpError(409,'This email cannot be used.',{email:'Choose another email.'});throw e;}res.json({ok:true});});
api.post('/contact',limit,async(req,res)=>{const b=req.body,user=req.session.userId?(await rows('SELECT id,first_name,last_name,email FROM users WHERE id=? AND is_active=1',[req.session.userId]))[0]:null;if(req.session.userId&&!user)throw new HttpError(401,'Please sign in again.');const result=await rows('INSERT INTO contact_messages(name,email,subject,message,user_id) VALUES(?,?,?,?,?)',[user?(user.first_name+' '+user.last_name).slice(0,100):text(b.name,'name',2,50),user?user.email:email(b.email),text(b.subject,'subject',3,50),text(b.message,'message',10,3000),user?.id||null]);res.status(201).json({id:result.insertId,message:user?'Inquiry received. Replies will appear in your notifications and Support inquiries.':'Inquiry received. Guest submissions cannot receive in-site replies; sign in for future inquiries.'});});
api.get('/support/messages',auth,async(req,res)=>res.set('Cache-Control','private, no-store').json(await rows('SELECT m.id,m.subject,m.created_at,(SELECT COUNT(*) FROM support_replies r WHERE r.message_id=m.id) reply_count FROM contact_messages m WHERE m.user_id=? ORDER BY m.id DESC LIMIT 100',[req.user.id])));
api.get('/support/messages/:id',auth,async(req,res)=>res.set('Cache-Control','private, no-store').json(await supportThread(req.params.id,req.user.id)));

api.get('/campaign',async(req,res)=>{res.set('Cache-Control','no-store');const p=await getPromotion(undefined,2);if(!visibleCampaign(p))return res.json(null);
 const entries=await rows("SELECT slug FROM products WHERE is_active=1 AND (id=? OR slug IN (?,?,?) OR sku IN (?,?,?)) ORDER BY FIELD(layout,'60','75','100'),id",[p.featured_product_id,...HOLIDAY_EDITIONS.map(e=>e.slug),...HOLIDAY_EDITIONS.map(e=>e.sku)]);
 const editions=await Promise.all(entries.map(e=>getProduct(e.slug,req.session.userId)));res.json({...p,active:activePromotion(p),server_now:Date.now(),featured:editions.find(e=>Number(e.id)===Number(p.featured_product_id))||editions[0]||null,editions});});

api.get('/product-options',(req,res)=>res.json(productOptions));

api.get('/promotions',async(req,res)=>{res.set('Cache-Control','no-store');const c=await getOffers(req.session.userId),now=Date.now();const visible=c.all.filter(p=>(p.audience!=='first_purchase'||!req.session.userId||c.eligible)&&(p.display_type==='popup'?visibleCampaign(p,now):activePromotion(p,now))).sort((a,b)=>b.priority-a.priority||a.id-b.id);
 const result=[];for(const p of visible){let entries=[];if(p.id===2)entries=await rows('SELECT slug FROM products WHERE is_active=1 AND sku IN (?,?,?)',HOLIDAY_EDITIONS.map(e=>e.sku));else if(p.featured_product_id)entries=await rows('SELECT slug FROM products WHERE is_active=1 AND id=?',[p.featured_product_id]);const editions=await Promise.all(entries.map(e=>getProduct(e.slug,req.session.userId)));result.push({...p,active:activePromotion(p,now),featured:editions.find(e=>Number(e.id)===Number(p.featured_product_id))||editions[0]||null,editions,server_now:now});}res.json(result);});

api.get('/notifications',auth,async(req,res)=>{res.set('Cache-Control','no-store');await syncPromoNotifications(req.user.id);const items=await rows('SELECT n.id,n.title,n.message,n.url,n.read_at,n.created_at,o.order_number FROM order_notifications n LEFT JOIN orders o ON o.id=n.order_id WHERE n.user_id=? ORDER BY n.id DESC LIMIT 50',[req.user.id]);const unread=(await rows('SELECT COUNT(*) total FROM order_notifications WHERE user_id=? AND read_at IS NULL',[req.user.id]))[0].total;res.json({items,unread});});
api.patch('/notifications/read',auth,async(req,res)=>{await rows('UPDATE order_notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE user_id=?',[req.user.id]);res.json({ok:true});});
api.patch('/notifications/:id/read',auth,async(req,res)=>{const result=await rows('UPDATE order_notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!result.affectedRows)throw new HttpError(404,'Notification not found.');res.json({ok:true});});

api.post('/addresses',auth,async(req,res)=>res.status(201).json({id:await saveAddress(req.user.id,req.body)}));
api.put('/addresses/:id',auth,async(req,res)=>res.json({id:await saveAddress(req.user.id,req.body,req.params.id)}));
api.delete('/addresses/:id',auth,async(req,res)=>{await removeAddress(req.user.id,req.params.id);res.json({ok:true});});
