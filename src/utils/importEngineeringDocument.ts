import type {Book,UserRole} from '../types';
import {buildStarterBook} from './starterBook';
import {applyBookDesignTheme} from '../data/bookDesignThemeCatalog';
import {parseEngineering,base64ToBytes,ENGINEERING_LIMIT} from './engineeringHandoff';
import {inspectEngineeringAppendix,nativeWardrobeAppendix} from './engineeringAppendices';
const safe=(v:unknown,max=800)=>typeof v==='string'?v.slice(0,max).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\`*_\[\]#]/g,'\\$&'):'';
const labels:Record<string,string>={heatTreatment:'Термообробка',coating:'Покриття',toleranceReference:'Норматив загальних допусків',toleranceScope:'Клас і область допусків',roughness:'Шорсткість',edges:'Крайки / задирки',inspection:'Контроль / випробування',notes:'Додаткові вимоги'};
export async function importEngineeringDocument(file:Blob,role:UserRole):Promise<Book>{
 if(!file.size||file.size>ENGINEERING_LIMIT)throw Error('Оберіть комплект .flengineering до 20 МіБ.');
 const bundle=parseEngineering(await file.text()),p=JSON.parse(bundle.project);
 const info=await inspectEngineeringAppendix({name:'FusionLab-drawing.pdf',bytes:base64ToBytes(bundle.pdfBase64),nativeWardrobe:nativeWardrobeAppendix(p)});
 const title=String(p.title).trim()||'Конструкторська документація';
 const author=typeof p.fields.author==='string'?p.fields.author.slice(0,100):'';
 const now=Date.now(),book=buildStarterBook({bookId:'BK-ENG-'+crypto.randomUUID(),title,author,role,now});
 const defaultContent=['Деталь: '+safe(title,100),...['designation','material','revision','reviewer'].map((k,i)=>[ ['Позначення','Матеріал','Ревізія','Перевірив'][i], safe(p.fields[k],100)]).filter(([,v])=>v).map(([k,v])=>k+': '+v),'Комплект креслень: '+info.pages+' арк. ('+[...new Set(info.formats)].join(', ')+')','Технічні вимоги',...Object.entries(labels).flatMap(([k,label])=>{const v=safe(p.requirements[k]);return v?[label+': '+v]:[];}),'Геометрію, розміри та штрихування змінюйте у Drawing Studio; векторні аркуші додано без масштабування.'].join('\n\n');
 const instruction=bundle.instructionText;
 const content=instruction===undefined?defaultContent:instruction.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 book.chapters[0].title=instruction===undefined?'Конструкторська документація':'Технологічна інструкція';book.chapters[0].sections[0]={...book.chapters[0].sections[0],title:instruction===undefined?'Пояснювальна записка і технічні вимоги':'Інструкція з виготовлення',content,wordCount:content.trim().split(/\s+/).length};
 book.layoutConfig=applyBookDesignTheme(book.layoutConfig,'dstu-technical');book.engineeringDocument=bundle;return book;
}
