"""Lokale PDF-Ausgabe und UBL-Entwurf. XML benötigt externe Fachvalidierung."""
import textwrap
import xml.etree.ElementTree as ET
import decimal
from store import totals

def pdf(record,settings,customer):
    d=record["data"]; t=totals(d)
    lines=[settings.get("company") or "MAAS SHK Office",settings.get("address") or "",
           record["kind"]+" #"+str(record["id"])+" - "+record["status"],
           d.get("name") or "",customer.get("name") or "",customer.get("address") or "", ""]
    for l in d.get("lines",[]):
        lines.append(str(l["qty"])+" x "+l["name"]+"   "+money(l["price"]))
    lines+=["","Netto "+money(t["net"]),"USt. "+money(t["tax"]),"Gesamt "+money(t["gross"]),
            "Fällig: "+str(d.get("due") or "-"),d.get("notes") or "",settings.get("email") or ""]
    wrapped=[part for line in lines for part in (textwrap.wrap(str(line),90) or [""])]
    pages=[wrapped[i:i+48] for i in range(0,len(wrapped),48)]
    objects=[b"",b"",b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    page_ids=[]
    for page in pages:
        pid=len(objects)+1; sid=pid+1; page_ids.append(pid)
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {sid} 0 R >>".encode())
        def esc(s): return str(s).encode("cp1252","replace").replace(b"\\",b"\\\\").replace(b"(",b"\\(").replace(b")",b"\\)")
        stream=b"BT /F1 11 Tf 40 800 Td 15 TL "+b" T* ".join(b"("+esc(l)+b") Tj" for l in page)+b" ET"
        objects.append(b"<< /Length "+str(len(stream)).encode()+b" >>\nstream\n"+stream+b"\nendstream")
    objects[0]=b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1]=("<< /Type /Pages /Count "+str(len(page_ids))+" /Kids ["+" ".join(f"{i} 0 R" for i in page_ids)+"] >>").encode()
    out=bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"); offsets=[0]
    for i,obj in enumerate(objects,1):
        offsets.append(len(out));out.extend(f"{i} 0 obj\n".encode()+obj+b"\nendobj\n")
    start=len(out);out.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for pos in offsets[1:]:out.extend(f"{pos:010d} 00000 n \n".encode())
    out.extend(f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode())
    return bytes(out)

def money(cents):
    return f"{cents/100:.2f} EUR".replace(".",",")

def ubl_draft(record,settings,customer):
    d=record["data"]
    if record["kind"]!="invoices" or record["status"] not in ("Gebucht","Teilbezahlt","Bezahlt") or d.get("kind")=="Storno":
        raise ValueError("Nur gebuchte Standardrechnungen ohne Storno exportieren.")
    if not settings.get("company") or not settings.get("address") or not customer.get("name") or not customer.get("address"):
        raise ValueError("Absender und Rechnungsempfänger mit Anschrift ergänzen.")
    ns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
    cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
    cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
    ET.register_namespace("",ns);ET.register_namespace("cac",cac);ET.register_namespace("cbc",cbc)
    root=ET.Element("{"+ns+"}Invoice")
    def agg(parent,key):return ET.SubElement(parent,"{"+cac+"}"+key)
    def val(parent,key,value,**attrs):
        e=ET.SubElement(parent,"{"+cbc+"}"+key,attrs);e.text=str(value);return e
    val(root,"ID","MAAS-"+str(record["id"]))
    val(root,"IssueDate",record["updated"][:10])
    val(root,"DueDate",d["due"])
    val(root,"InvoiceTypeCode","380");val(root,"DocumentCurrencyCode","EUR")
    for key,name,address in (("AccountingSupplierParty",settings["company"],settings["address"]),
                             ("AccountingCustomerParty",customer["name"],customer["address"])):
        party=agg(agg(root,key),"Party")
        val(agg(party,"PartyName"),"Name",name)
        val(agg(party,"PostalAddress"),"StreetName",address)
    t=totals(d)
    def amount(parent,key,c):val(parent,key,f"{decimal.Decimal(c)/100:.2f}",currencyID="EUR")
    amount(agg(root,"TaxTotal"),"TaxAmount",t["tax"])
    mt=agg(root,"LegalMonetaryTotal")
    for key,c in (("LineExtensionAmount",t["net"]),("TaxExclusiveAmount",t["net"]),("TaxInclusiveAmount",t["gross"]),("PayableAmount",t["gross"])):
        amount(mt,key,c)
    for i,line in enumerate(d["lines"],1):
        l=agg(root,"InvoiceLine");val(l,"ID",i);val(l,"InvoicedQuantity",line["qty"],unitCode="C62")
        cents=int((decimal.Decimal(line["qty"])*line["price"]).quantize(decimal.Decimal("1"),rounding=decimal.ROUND_HALF_UP))
        amount(l,"LineExtensionAmount",cents);val(agg(l,"Item"),"Name",line["name"])
        amount(agg(l,"Price"),"PriceAmount",line["price"])
    return ET.tostring(root,encoding="utf-8",xml_declaration=True)
