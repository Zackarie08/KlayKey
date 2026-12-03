import {rows,json} from '../database/connection.js';
export async function recordCheckoutStock(db,productId,quantity,number){
 // The storefront still operates before the owner applies the optional admin SQL.
 try{await rows('INSERT INTO stock_movements(product_id,actor_id,delta,balance,reason) SELECT id,NULL,?,stock_quantity,? FROM products WHERE id=?',[-quantity,'Checkout '+number,productId],db);}catch(e){if(e.code!=='ER_NO_SUCH_TABLE')throw e;}
}

// Caller must lock products before the order and validate its current status.
export async function restoreOrderStock(db,order,actorId){
 const items=await rows('SELECT snapshot,quantity FROM order_items WHERE order_id=?',[order.id],db),demand=new Map();
 for(const item of items)for(const c of json(item.snapshot).components||[])demand.set(Number(c.productId),(demand.get(Number(c.productId))||0)+c.quantity*item.quantity);
 for(const [productId,n] of demand){await rows('UPDATE products SET stock_quantity=stock_quantity+? WHERE id=?',[n,productId],db);const p=(await rows('SELECT stock_quantity FROM products WHERE id=?',[productId],db))[0];if(p)await rows('INSERT INTO stock_movements(product_id,actor_id,delta,balance,reason) VALUES(?,?,?,?,?)',[productId,actorId,n,p.stock_quantity,'Cancelled '+order.order_number],db);}
}
