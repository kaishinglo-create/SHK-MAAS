import { z } from 'zod';
import { prisma } from '@maas/db';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Permission, Role } from '@maas/shared';
const exec=promisify(execFile);
type AuthRequest=FastifyRequest & {user?:{sub:string;role:Role;deviceId:string;email:string}};
type Guard=(p:Permission)=>(r:AuthRequest,reply:FastifyReply)=>Promise<unknown>;
const party=z.object({name:z.string().min(1),street:z.string().min(1),zip:z.string().min(1),city:z.string().min(1),country:z.string().length(2),email:z.string().email()});
const seller=party.extend({vatId:z.string().min(1),contact:z.string().min(1),phone:z.string().min(3),iban:z.string().min(15)});
function fail(message:string,statusCode=409):never {throw Object.assign(new Error(message),{statusCode});}
export async function invoiceSnapshot(tx:any,data:any,number:string) {
  // Snapshot at posting time when the required e-invoice details are configured.
  if(!process.env.MAAS_EINVOICE_SELLER || !data.serviceDate || !data.dueDate || !data.buyerReference || ![7,19].includes(data.vatPercent)) return null;
  let s:unknown;try{s=JSON.parse(process.env.MAAS_EINVOICE_SELLER);}catch{fail('INVALID_SELLER_CONFIG',500);}
  const parsed=seller.safeParse(s);if(!parsed.success) fail('INVALID_SELLER_CONFIG',500);
  const c=await tx.customer.findUnique({where:{id:data.customerId}});
  if(!c) fail('CUSTOMER_NOT_FOUND');
  const buyer=party.safeParse({name:c.companyName||[c.firstName,c.lastName].join(' '),street:c.street,zip:c.zip,city:c.city,country:c.country,email:c.email});
  if(!buyer.success) return null;
  return {seller:parsed.data,buyer:buyer.data,number,issueDate:new Date().toISOString().slice(0,10),serviceDate:data.serviceDate,dueDate:data.dueDate,buyerReference:data.buyerReference,vatPercent:data.vatPercent,lines:data.lines};
}
const esc=(v:unknown)=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const money=(n:number)=>(n/100).toFixed(2);
function partyXml(p:any,supplier:boolean) {
  const tag=supplier?'AccountingSupplierParty':'AccountingCustomerParty';
  return `<cac:${tag}><cac:Party><cbc:EndpointID schemeID="EM">${esc(p.email)}</cbc:EndpointID>
  <cac:PostalAddress><cbc:StreetName>${esc(p.street)}</cbc:StreetName><cbc:CityName>${esc(p.city)}</cbc:CityName><cbc:PostalZone>${esc(p.zip)}</cbc:PostalZone><cac:Country><cbc:IdentificationCode>${esc(p.country)}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
  ${supplier?`<cac:PartyTaxScheme><cbc:CompanyID>${esc(p.vatId)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`:''}
  <cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
  ${supplier?`<cac:Contact><cbc:Name>${esc(p.contact)}</cbc:Name><cbc:Telephone>${esc(p.phone)}</cbc:Telephone><cbc:ElectronicMail>${esc(p.email)}</cbc:ElectronicMail></cac:Contact>`:''}
  </cac:Party></cac:${tag}>`;
}
export function renderInvoice(s:any) {
  const net=s.lines.reduce((a:number,l:any)=>a+l.quantity*l.unitCents,0), tax=Math.round(net*s.vatPercent/100);
  const amt=(tag:string,n:number)=>`<cbc:${tag} currencyID="EUR">${money(n)}</cbc:${tag}>`;
  const category=`<cbc:ID>S</cbc:ID><cbc:Percent>${s.vatPercent}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
  <Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID><cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${esc(s.number)}</cbc:ID><cbc:IssueDate>${esc(s.issueDate)}</cbc:IssueDate><cbc:DueDate>${esc(s.dueDate)}</cbc:DueDate><cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:BuyerReference>${esc(s.buyerReference)}</cbc:BuyerReference>
  ${partyXml(s.seller,true)}${partyXml(s.buyer,false)}
  <cac:Delivery><cbc:ActualDeliveryDate>${esc(s.serviceDate)}</cbc:ActualDeliveryDate></cac:Delivery>
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>${esc(s.seller.iban)}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal>${amt('TaxAmount',tax)}<cac:TaxSubtotal>${amt('TaxableAmount',net)}${amt('TaxAmount',tax)}<cac:TaxCategory>${category}</cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
  <cac:LegalMonetaryTotal>${amt('LineExtensionAmount',net)}${amt('TaxExclusiveAmount',net)}${amt('TaxInclusiveAmount',net+tax)}${amt('PayableAmount',net+tax)}</cac:LegalMonetaryTotal>
  ${s.lines.map((l:any,i:number)=>`<cac:InvoiceLine><cbc:ID>${i+1}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">${l.quantity}</cbc:InvoicedQuantity>${amt('LineExtensionAmount',l.quantity*l.unitCents)}<cac:Item><cbc:Name>${esc(l.description)}</cbc:Name><cac:ClassifiedTaxCategory>${category}</cac:ClassifiedTaxCategory></cac:Item><cac:Price>${amt('PriceAmount',l.unitCents)}</cac:Price></cac:InvoiceLine>`).join('')}
  </Invoice>`;
}
export function registerEinvoice(app:FastifyInstance,guard:Guard) {
  app.get('/einvoices/:id/xml',{preHandler:[guard('invoices:approve')]},async (req:AuthRequest,reply)=>{
    const id=z.string().uuid().parse((req.params as any).id);
    const rec=await prisma.erpRecord.findFirst({where:{id,kind:'invoices',status:{in:['POSTED','PART_PAID','PAID']}}});
    if(!rec) fail('POSTED_INVOICE_REQUIRED',404);
    let artifact=await prisma.invoiceArtifact.findUnique({where:{invoiceId:id}});
    if(!artifact) {
      const snapshot=(rec.data as any).invoiceSnapshot;
      if(!snapshot) fail('EINVOICE_SNAPSHOT_REQUIRED');
      const validator=process.env.MAAS_XRECHNUNG_VALIDATOR;
      if(!validator || !isAbsolute(validator)) fail('VALIDATOR_REQUIRED');
      const xml=renderInvoice(snapshot),dir=await mkdtemp(join(tmpdir(),'maas-einvoice-')),file=join(dir,'invoice.xml');
      try {
        await writeFile(file,xml,{mode:0o600});
        await exec(validator,[file],{timeout:60000,maxBuffer:1_000_000});
      } catch {fail('EINVOICE_VALIDATION_FAILED',422);}
      finally {await rm(dir,{recursive:true,force:true});}
      const sha256=createHash('sha256').update(xml).digest('hex');
      try {artifact=await prisma.invoiceArtifact.create({data:{invoiceId:id,xml,sha256}});}
      catch {artifact=await prisma.invoiceArtifact.findUnique({where:{invoiceId:id}});if(!artifact) fail('ARTIFACT_FAILED',500);}
      await prisma.auditLog.create({data:{action:'einvoice.validated',entity:'erp_record',entityId:id,actorId:req.user!.sub,meta:{sha256:artifact.sha256}}});
    }
    return reply.type('application/xml; charset=utf-8').header('Content-Disposition','attachment; filename="invoice-'+id+'.xml"').send(artifact.xml);
  });
}
