import test from 'node:test';
import assert from 'node:assert/strict';
import {cancelOrder,canCustomerCancel} from '../server/services/orders.js';
import {pool} from '../server/database/connection.js';
import {staffAllowed,staffDestination} from '../public/js/staff-access.js';
function database(t,{status='confirmed',owner=4,failNotification=false}={}){
 const order={id:8,user_id:owner,order_number:'KK-TEST',status},writes=[];let stock=10,commits=0,rollbacks=0,before;
 const db={async beginTransaction(){before={status:order.status,stock};},async commit(){commits++;},async rollback(){rollbacks++;Object.assign(order,{status:before.status});stock=before.stock;},release(){},async execute(sql,args){
  if(sql.startsWith('SELECT id FROM products'))return [[{id:2}]];
  if(sql.startsWith('SELECT * FROM orders')){assert.match(sql,/FOR UPDATE/);return [args[1]===owner?[{...order}]:[]];}
  if(sql.startsWith('SELECT snapshot'))return [[{quantity:2,snapshot:{components:[{productId:2,quantity:3}]}},{quantity:1,snapshot:JSON.stringify({components:[{productId:2,quantity:1}]})}]];
  if(sql.startsWith('SELECT stock_quantity'))return [[{stock_quantity:stock}]];
  writes.push({sql,args});
  if(sql.startsWith('UPDATE products'))stock+=args[0];
  if(sql.startsWith('UPDATE orders'))order.status='cancelled';
  if(failNotification&&sql.startsWith('INSERT INTO order_notifications'))throw Error('Notification unavailable');
  return [{affectedRows:1}];
 }};t.mock.method(pool,'getConnection',async()=>db);
 return {order,writes,get stock(){return stock;},get commits(){return commits;},get rollbacks(){return rollbacks;}};
}
const input={reason:'Ordered the wrong layout',expected_status:'confirmed'};
test('Only pending and confirmed orders can be cancelled by their customer',()=>{for(const status of ['pending','confirmed'])assert.equal(canCustomerCancel(status),true);for(const status of ['processing','ready-to-ship','shipped','completed','cancelled',undefined])assert.equal(canCustomerCancel(status),false);});
for(const status of ['pending','confirmed'])test('Customer cancels '+status+' once with snapshot stock restoration and notification',async t=>{
 const d=database(t,{status});await cancelOrder('KK-TEST',4,{...input,expected_status:status});assert.equal(d.stock,17);assert.equal(d.order.status,'cancelled');assert.equal(d.commits,1);
 const notification=d.writes.find(w=>w.sql.includes('INSERT INTO order_notifications'));assert.equal(notification.args[0],4);assert.match(notification.args[3],/Cancelled by customer/);
 assert.equal(d.writes.filter(w=>w.sql.includes('INSERT INTO stock_movements')).length,1);
 const count=d.writes.length;await cancelOrder('KK-TEST',4,{...input,expected_status:status});assert.equal(d.stock,17);assert.equal(d.writes.length,count);
});
test('Another customer cannot cancel or discover an order',async t=>{const d=database(t);await assert.rejects(cancelOrder('KK-TEST',99,input),{status:404});assert.equal(d.writes.length,0);});
for(const status of ['processing','ready-to-ship','shipped','completed'])test('Cancellation blocked after '+status,async t=>{const d=database(t,{status});await assert.rejects(cancelOrder('KK-TEST',4,input),/Preparation/);assert.equal(d.writes.length,0);});
test('Stale status rejected before any inventory mutation',async t=>{const d=database(t);await assert.rejects(cancelOrder('KK-TEST',4,{...input,expected_status:'pending'}),/changed/);assert.equal(d.writes.length,0);});
test('Notification failure rolls back cancellation and inventory',async t=>{const d=database(t,{failNotification:true});await assert.rejects(cancelOrder('KK-TEST',4,input),/Notification/);assert.equal(d.stock,10);assert.equal(d.order.status,'confirmed');assert.equal(d.commits,0);assert.equal(d.rollbacks,1);});
test('Staff portals respect roles and keep redirects inside their workspace',()=>{
 assert.equal(staffAllowed('admin','admin'),true);assert.equal(staffAllowed('admin','super_admin'),true);assert.equal(staffAllowed('admin','delivery'),false);assert.equal(staffAllowed('delivery','admin'),false);assert.equal(staffAllowed('delivery','delivery'),true);
 for(const value of ['https://evil.test','//evil.test','/admin/login','/delivery','/admin/../login','/admin\\evil'])assert.equal(staffDestination('admin',value),'/admin');
 assert.equal(staffDestination('admin','/admin?view=orders&record=9'),'/admin?view=orders&record=9');assert.equal(staffDestination('delivery','/delivery?id=4'),'/delivery?id=4');
});
