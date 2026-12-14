"""Pruebas de integración con un PDF híbrido y un formulario multipágina."""
import unittest
import io
import pymupdf as fitz
from app import app
import forms_pdf
import test_forms
import test_tables

def mixed():
    with fitz.open() as scan, fitz.open() as src:
        p=scan.new_page(width=480,height=305)
        p.insert_text((38,80),'MARZO DE 2026',fontsize=23)
        p.insert_text((38,148),'Informe de gastos',fontsize=22)
        p.insert_text((38,231),'Total de ingresos',fontsize=22)
        sheet=src.new_page(width=480,height=380)
        sheet.insert_text((38,46),'Encabezado digital',fontsize=20)
        sheet.insert_image((0,75,480,380),pixmap=p.get_pixmap(dpi=250))
        return src.tobytes(deflate=True)

class TestStructure(unittest.TestCase):
    def setUp(self):
        self.client=app.test_client()
        self.headers={'X-Pliego':'1'}
    def load(self,pdf):
        req=self.client.post('/api/open',data={'file':(io.BytesIO(pdf),'test.pdf')},headers=self.headers)
        self.assertEqual(req.status_code,200,req.data[:240])
        data=req.get_json()
        self.key=data['key']
        self.addCleanup(self.post,'close')
        return data['pages']
    def post(self,name,**opts):
        result=self.client.post('/api/'+name,headers=self.headers,json={'key':self.key,**opts})
        self.assertLess(result.status_code,300,result.data[:300])
        return result
    def test_mixed(self):
        p=self.load(mixed())[0]
        self.assertTrue(p['hasImages'])
        self.assertEqual(len(p['blocks']),1)
        lines=self.post('ocr',src=0,lang='spa',mode='papel',mixed=True).get_json()['blocks']
        self.assertEqual(len(lines),3,lines)
        self.assertFalse(any('digital' in b['text'] for b in lines))
        specs=[dict(src=0,hidden=[lines[1]['id'],p['blocks'][0]['id']],ocr='spa',ocrMode='papel',
                    items=[dict(lines[1],text='Informe revisado'),dict(p['blocks'][0],text='Nuevo informe')])]
        self.post('render',page=specs[0],scale=1,preview=True)
        with fitz.open('pdf',self.post('export',pages=specs).data) as out:
            text=out[0].get_text()
            self.assertIn('Nuevo informe',text)
            self.assertIn('Informe revisado',text)
            self.assertIn('ingresos',text)
            self.assertNotIn('gastos',text)
            self.assertNotIn('Encabezado',text)

    def test_forms(self):
        with fitz.open('pdf',test_forms.sample()) as src:
            src.new_page()
            pdf=src.tobytes()
        first,second=self.load(pdf)
        self.assertNotIn('EV-2026',' '.join(b['text'] for b in first['blocks']))
        name=next(f for f in first['fields'] if f['name']=='nombre')
        head=next(b for b in first['blocks'] if b['text']=='Registro de participantes')
        forms=dict(src=0,hidden=[head['id']],items=[dict(head,text='Lista de invitados')],fields={name['id']:'Ana Pérez'})
        plain=dict(src=1,hidden=[],items=[],newFields=[dict(kind='text',name='Nuevo',value='Sí',x=30,y=30,w=180,h=22)])
        with fitz.open('pdf',self.post('export',pages=[plain,forms]).data) as out:
            self.assertIn('Lista de invitados',out[1].get_text())
            self.assertEqual(test_forms.by_name(out[1])['nombre']['value'],'Ana Pérez')
            self.assertEqual(forms_pdf.extract(out[0])[0]['value'],'Sí')

    def test_grid(self):
        self.load(test_tables.sample())
        table,=self.post('tables',src=0).get_json()['tables']
        self.assertEqual(table['cells'][5]['text'],'800')
        self.assertEqual(table['cells'][8]['text'],'')
        self.assertEqual(table['rows'],4)
        self.assertEqual(table['cols'],3)
