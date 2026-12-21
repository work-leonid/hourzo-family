export function endpoint(id){
 const domain=process.env.PLANIMO_DOMAIN;
 if(!domain||!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain))throw Error("Set PLANIMO_DOMAIN");
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error("Set PLANIMO_FAMILY");
 const sub=process.env.PLANIMO_SUBDOMAIN||"app";
 if(!/^[a-z0-9-]+$/.test(sub))throw Error("Invalid PLANIMO_SUBDOMAIN");
 return "https://"+sub+"."+domain+"/api/families/"+id+"/";
}
