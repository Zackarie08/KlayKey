import {state,api,session,esc,field,formError,bindForm,toast} from '../core.js';
import {passwordField,bindPasswordToggles} from '../password-field.js';
import {staffAllowed,staffDestination} from '../staff-access.js';
export async function staffPortal(main){
 const portal=location.pathname.startsWith('/admin/')?'admin':'delivery',label=portal==='admin'?'Admin':'Delivery',target=staffDestination(portal,new URLSearchParams(location.search).get('returnTo'));
 document.title=label+' sign in · KlayKey';
 if(state.user&&staffAllowed(portal,state.user.role)){location.replace(target);return;}
 main.innerHTML=`<section class="container section"><div class="panel stack" style="max-width:520px;margin-inline:auto"><span class="eyebrow">STAFF WORKSPACE</span><h1>${label} sign in</h1><p>${portal==='admin'?'Manage orders, products and store operations.':'View assigned deliveries and update their progress.'}</p>${state.user?`<p class="notice">Signed in as ${esc(state.user.email)}. This account does not have ${label.toLowerCase()} access.</p><button class="button" id="staff-switch">Sign out and use another account</button>`:`<form id="login" class="stack">${formError()}${field('email','Email address','',{type:'email',max:254,autocomplete:'email'})}${passwordField('password','Password',{autocomplete:'current-password'})}<button class="button" type="submit">Sign in to ${label.toLowerCase()}</button></form>`}<a href="${portal==='admin'?'/delivery/login':'/admin/login'}">${portal==='admin'?'Delivery':'Admin'} sign in →</a><a href="/">Back to store</a></div></section>`;
 bindPasswordToggles(main);
 if(state.user){const button=main.querySelector('#staff-switch');button.onclick=async()=>{button.disabled=true;try{await api('/auth/logout',{method:'POST'});await session();await staffPortal(main);}catch(e){toast(e.message);button.disabled=false;}};}
 else bindForm('login',async data=>{await api('/auth/login',{method:'POST',body:data});await session();await staffPortal(main);});
}
