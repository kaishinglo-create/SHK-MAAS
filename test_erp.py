import concurrent.futures
import json
import re
import subprocess
import sys
import tempfile
import unittest
import urllib.request
import urllib.error
from pathlib import Path
import store
import ki_core

class ERPTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.db=Path(self.temp.name)/"erp.sqlite3";store.init(self.db)
        self.customer=store.create(self.db,"customers",{"name":"Testkunde"})
    def tearDown(self): self.temp.cleanup()
    def test_chain_payment_cancel(self):
        offer=store.create(self.db,"offers",{"name":"Heizung","customer":self.customer,"tax":19,
              "lines":[{"name":"Montage","qty":"2.5","price":"80.00"}]})
        store.transition(self.db,"offers",offer,"Versandbereit")
        store.transition(self.db,"offers",offer,"Angenommen")
        confirmation=store.convert(self.db,"offers",offer)
        with self.assertRaises(ValueError): store.convert(self.db,"offers",offer)
        store.transition(self.db,"confirmations",confirmation,"Bestätigt")
        invoice=store.convert(self.db,"confirmations",confirmation)
        store.transition(self.db,"invoices",invoice,"Gebucht")
        with store.dbopen(self.db) as db:
            self.assertEqual(store.totals(store.get(db,"invoices",invoice)["data"])["gross"],23800)
        store.payment(self.db,invoice,"100")
        with self.assertRaises(ValueError): store.cancel_invoice(self.db,invoice)
        store.payment(self.db,invoice,"138")
        with self.assertRaises(ValueError): store.payment(self.db,invoice,"1")
    def test_cancel(self):
        i=store.create(self.db,"invoices",{"name":"Test","customer":self.customer,"tax":19,"due":"2027-01-01","lines":[{"name":"Arbeit","qty":1,"price":100}]})
        store.transition(self.db,"invoices",i,"Gebucht")
        c=store.cancel_invoice(self.db,i)
        with store.dbopen(self.db) as db:
            self.assertEqual(store.get(db,"invoices",i)["status"],"Storniert")
            self.assertEqual(store.totals(store.get(db,"invoices",c)["data"])["gross"],-11900)
        with self.assertRaises(ValueError): store.cancel_invoice(self.db,i)
    def test_stock(self):
        item=store.create(self.db,"items",{"name":"Ventil","stock":2,"price":20})
        order=store.create(self.db,"orders",{"name":"Einkauf","lines":[{"name":"Ventil","qty":3,"price":10,"item":item}]})
        store.transition(self.db,"orders",order,"Bestellt")
        store.transition(self.db,"orders",order,"Geliefert")
        self.assertEqual(store.extras(self.db)["stock"][str(item)],5)
        with self.assertRaises(ValueError): store.stock_adjust(self.db,item,-6,"Ausgabe")
        store.stock_adjust(self.db,item,-2,"Ausgabe")
        self.assertEqual(store.extras(self.db)["stock"][str(item)],3)
        with self.assertRaises(ValueError): store.transition(self.db,"orders",order,"Geliefert")
    def test_maintenance(self):
        r=store.create(self.db,"maintenance",{"name":"Wartung","customer":self.customer,"interval":1,"due":"2027-01-31"})
        a=store.schedule(self.db,r)
        with store.dbopen(self.db) as db:
            self.assertEqual(store.get(db,"maintenance",r)["data"]["due"],"2027-02-28")
            self.assertEqual(store.get(db,"appointments",a)["status"],"Geplant")
    def test_import_and_conflicts(self):
        rows=[{"name":"Anna"},{"name":"Anna"},{"name":"Berta"}]
        self.assertEqual(store.import_rows(self.db,"customers",rows),{"new":2,"skipped":1})
        self.assertEqual(len(store.list_all(self.db)),1)
        store.import_rows(self.db,"customers",rows,True)
        self.assertEqual(len(store.list_all(self.db)),3)
        with store.dbopen(self.db) as db: r=store.get(db,"customers",self.customer)
        store.edit(self.db,"customers",self.customer,{"name":"Test neu"},r["version"])
        with self.assertRaises(ValueError): store.edit(self.db,"customers",self.customer,{"name":"Alt"},r["version"])
    def test_validation(self):
        with self.assertRaises(ValueError): store.create(self.db,"invoices",{"name":"X","customer":self.customer,"lines":[{"name":"X","qty":1,"price":1}]})
        with self.assertRaises(ValueError): store.create(self.db,"properties",{"name":"X","customer":999})
    def test_ki_limits(self):
        path=Path(self.temp.name)/"ki.sqlite3";ki_core.init(path)
        ki_core.change(path,"quota",{"quota":100})
        ki_core.change(path,"member",{"name":"Büro","quota":60})
        def book(_):
            try: ki_core.change(path,"usage",{"id":1,"module":"Backoffice","tokens":10});return 1
            except ValueError:return 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(sum(pool.map(book,range(20))),6)
    def test_http(self):
        proc=subprocess.Popen([sys.executable,str(Path(__file__).with_name("server.py")),"--port","0","--data-dir",self.temp.name],stdout=subprocess.PIPE,text=True)
        try:
            url=re.search(r"http://127\.0\.0\.1:\d+",proc.stdout.readline()).group()
            page=urllib.request.urlopen(url).read().decode()
            token=re.search(r'name="csrf-token" content="([^"]+)"',page).group(1)
            data=json.load(urllib.request.urlopen(url+"/api/state"))
            self.assertIn("service",data["specs"])
            req=urllib.request.Request(url+"/api/create",data=b'{"kind":"customers","data":{"name":"Neu"}}',headers={"Content-Type":"application/json"})
            with self.assertRaises(urllib.error.HTTPError) as err: urllib.request.urlopen(req)
            self.assertEqual(err.exception.code,403)
            req.add_header("X-CSRF-Token",token)
            self.assertTrue(json.load(urllib.request.urlopen(req))["ok"])
        finally:
            proc.terminate();proc.wait(timeout=5);proc.stdout.close()

if __name__=="__main__":unittest.main()
