const mockValues = new Map<string, string | number | boolean>();
jest.mock('react-native-mmkv', () => ({createMMKV:()=>({
  getAllKeys:()=>[...mockValues.keys()],getString:(key:string)=>typeof mockValues.get(key)==='string'?mockValues.get(key):undefined,
  getNumber:(key:string)=>typeof mockValues.get(key)==='number'?mockValues.get(key):undefined,
  getBoolean:(key:string)=>typeof mockValues.get(key)==='boolean'?mockValues.get(key):undefined,
  set:(key:string,value:string|number|boolean)=>mockValues.set(key,value),clearAll:()=>mockValues.clear(),
})}));
jest.mock('react-native-quick-crypto', () => ({}));
jest.mock('@dr.pogodin/react-native-fs',()=>({CachesDirectoryPath:'/cache',DocumentDirectoryPath:'/docs',exists:jest.fn(async()=>false),readDir:jest.fn(),readFile:jest.fn(),unlink:jest.fn(),mkdir:jest.fn(),copyFile:jest.fn()}));
jest.mock('@react-native-documents/picker',()=>({keepLocalCopy:jest.fn()}));
jest.mock('react-native-nitro-unzip',()=>({getUnzip:jest.fn()}));
import {readDir,readFile} from '@dr.pogodin/react-native-fs';
import {inspectLegacyBackupDirectory} from '../src/core/legacyBackupArchive';
import {convertLegacyBackup} from '../src/data/legacyBackup';
import {restoreLegacyBackup} from '../src/data/legacyRestore';
import {appStorage} from '../src/data/storage';

const xml=(content:string)=>`<?xml version='1.0' encoding='utf-8' standalone='yes' ?><map>${content}</map>`;
const current=()=>JSON.parse(String(mockValues.get('reader.preferences.v1')));
beforeEach(()=>{mockValues.clear();jest.clearAllMocks();mockValues.set('reader.preferences.v1',JSON.stringify({fontSize:25,screenTimeoutSeconds:600,theme:'night'}));});

test('readConfig.json without config.xml preserves the current timeout', async()=>{
  const preview=convertLegacyBackup({'readConfig.json':'[{"textSize":21}]'});
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
  expect(current()).toMatchObject({fontSize:21,screenTimeoutSeconds:600});
});

test('loads real snapshot shape and applies keep_light after readConfig without losing other preferences', async()=>{
  const files={'config.xml':xml('<string name="keep_light">&#51;00</string><boolean name="unrelated" value="true" />'),'readConfig.json':'[{"textSize":21}]'};
  jest.mocked(readDir).mockResolvedValue(Object.keys(files).map(name=>({name,path:'/stage/'+name,isFile:()=>true,isDirectory:()=>false})) as never);
  jest.mocked(readFile).mockImplementation(async path=>files[String(path).split('/').pop() as keyof typeof files]);
  const preview=await inspectLegacyBackupDirectory('/stage','','token',{});
  expect(preview.importedFiles).toContain('config.xml');
  expect(preview.warnings.join(' ')).toMatch(/其他|部分/);
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
  expect(current()).toMatchObject({fontSize:21,screenTimeoutSeconds:300});
});

test('keep_light is restored even when readConfig is ignored, as in BackupConfig', async()=>{
  const preview=convertLegacyBackup({'config.xml':xml('<string name="keep_light">-1</string>'),'readConfig.json':'[{"textSize":21}]'});
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{readConfig:true});
  expect(current()).toMatchObject({fontSize:25,screenTimeoutSeconds:-1,theme:'night'});
});

test('last duplicate preference wins and unsupported values do not reset existing settings', async()=>{
  const valid=convertLegacyBackup({'config.xml':xml('<string name="keep_light">60</string><string name="keep_light">0</string>')});
  await restoreLegacyBackup(JSON.stringify(valid.payload),appStorage,{});
  expect(current().screenTimeoutSeconds).toBe(0);
  for(const item of ['<string name="keep_light">123</string>','<int name="keep_light" value="60"/>','<string name="keep_light"> 60 </string>']) {
    const preview=convertLegacyBackup({'config.xml':xml(item),'bookSource.json':'[{"bookSourceUrl":"https://test.invalid","bookSourceName":"test"}]'});
    expect(preview.warnings.join(' ')).toContain('config.xml');
    await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
    expect(current().screenTimeoutSeconds).toBe(0);
  }
});

test('malformed XML, unsupported entities and nesting never apply a value', async()=>{
  for(const config of [xml('<string name="keep_light">60</map>'),xml('<string name="keep_light">&secret;</string>'),xml('<set name="x"><string name="keep_light">60</string></set>'),xml('<string name="keep_light">60</string><broken>'),xml('<string name="keep_light">60</string><int name="invalid" value="oops"/>')]) {
    const preview=convertLegacyBackup({'config.xml':config,'bookSource.json':'[{"bookSourceUrl":"https://test.invalid","bookSourceName":"test"}]'});
    await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
    expect(current().screenTimeoutSeconds).toBe(600);
  }
});

test('accepts normal escaped XML attributes and CDATA in snapshots', async()=>{
  const preview=convertLegacyBackup({'config.xml':xml('<string name="author\'s name">A &amp; B</string><string name="keep_light"><![CDATA[60]]></string>')});
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
  expect(current().screenTimeoutSeconds).toBe(60);
});

test('rejects DTDs and overly large tags without altering preferences', async()=>{
  for (const config of [
    '<!DOCTYPE map [<!ENTITY x "60">]>'+xml('<string name="keep_light">&x;</string>'),
    xml('<string name="'+ 'x'.repeat(70_000) +'">unused</string><string name="keep_light">60</string>'),
  ]) {
    const preview=convertLegacyBackup({'config.xml':config,'bookSource.json':'[{"bookSourceUrl":"https://test.invalid","bookSourceName":"test"}]'});
    await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
    expect(current().screenTimeoutSeconds).toBe(600);
    expect(preview.warnings.join(' ')).toContain('config.xml');
  }
});

test('Android flags honor the independent direction restore group and preserve unrelated values', async () => {
  const flags = xml('<boolean name="mangaRightToLeft" value="true"/><boolean name="enableMangaHorizontalScroll" value="true"/><boolean name="paragraphReadMode" value="true"/><boolean name="paragraphReadControls" value="false"/>');
  const backup = JSON.stringify(convertLegacyBackup({'config.xml': flags}).payload);
  await restoreLegacyBackup(backup,appStorage,{readConfig:true});
  expect(current()).toMatchObject({fontSize:25, mangaHorizontal:true, paragraphReadMode:true, paragraphReadControls:false});
  expect(current().mangaRightToLeft).toBeUndefined();
  await restoreLegacyBackup(backup,appStorage,{});
  expect(current()).toMatchObject({fontSize:25, mangaRightToLeft:true, mangaHorizontal:true});
  const old = convertLegacyBackup({'config.xml':xml('<boolean name="enableMangaHorizontalScroll" value="false"/>')});
  await restoreLegacyBackup(JSON.stringify(old.payload),appStorage,{});
  expect(current()).toMatchObject({mangaHorizontal:false,mangaRightToLeft:false,paragraphReadMode:true});
});

test('record layout, metadata and RSS toggles restore independently of readConfig',async()=>{
  mockValues.set('reading.record-layout.v1','{"fixed":false,"simple":true}');
  mockValues.set('general.preferences.v1','{"threadCount":18}');
  const preview=convertLegacyBackup({'config.xml':xml(
    '<boolean name="readRecordSimpleLayout" value="false"/><boolean name="readRecordUseDays" value="true"/>'+
    '<boolean name="readRecordShowSeconds" value="false"/><boolean name="enableReadRecord" value="false"/>'+
    '<boolean name="enableRssReadRecord" value="false"/><string name="bookMetadataSync">ask</string>')});
  expect(preview.warnings).toEqual([]);
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{readConfig:true});
  expect(JSON.parse(String(mockValues.get('reading.record-layout.v1')))).toEqual({fixed:false,simple:false,useDays:true,showSeconds:false});
  expect(JSON.parse(String(mockValues.get('general.preferences.v1')))).toEqual({threadCount:18,bookMetadataSync:'ask'});
  expect(mockValues.get('reading.record-enabled.v1')).toBe('false');
  expect(mockValues.get('rss.record-enabled.v1')).toBe('false');
  expect(current()).toEqual({fontSize:25,screenTimeoutSeconds:600,theme:'night'});
});

test('Android history covers only remap from the expected directory, keeping exact counters', async()=>{
  const preview=convertLegacyBackup({'readRecord.json':JSON.stringify(
    ['/android/readRecordCovers/a b.cover','/android/readRecordCovers/missing','https://site/readRecordCovers/a','/android/readRecordCovers/old'].map((coverUrl,i)=>({coverUrl,bookName:String(i),deviceId:'other',author:'A',readTime:'9007199254740993'}))
  )},1,{recordRoot:'/docs/new/readRecordCovers',recordFiles:{'a b.cover':'a b.cover'},existingRecordFiles:{old:'/docs/readRecordCovers/old'}});
  await restoreLegacyBackup(JSON.stringify(preview.payload),appStorage,{});
  const rows=JSON.parse(String(mockValues.get('reading.records.v1')));
  expect(rows.map((r:{coverUrl?:string})=>r.coverUrl)).toEqual(['file:///docs/new/readRecordCovers/a%20b.cover',undefined,'https://site/readRecordCovers/a','file:///docs/readRecordCovers/old']);
  expect(rows[0].readTime).toBe('9007199254740993');
});

test('only books accepted in the same restore receive memos, and the reader toggle obeys the readConfig exclusion',async()=>{
  const files={'bookshelf.json':JSON.stringify([{bookUrl:'book',name:'New'},{bookUrl:'file',name:'Local',origin:'loc_book'}]),
  'bookMemo.json':JSON.stringify(['file','book','orphan'].map(bookUrl=>({bookUrl,content:'text',updatedAt:110}))),
  'config.xml':xml('<boolean name="showBookMemo" value="true"/>')};
  const preview=convertLegacyBackup(files);
  expect(preview.importedFiles).toContain('bookMemo.json');
  const input=JSON.stringify(preview.payload);
  await restoreLegacyBackup(input,appStorage,{localBook:true,readConfig:true});
  expect(current().showBookMemo).toBeUndefined();
  expect(JSON.parse(String(mockValues.get('library.memos.v1')))).toEqual([{bookUrl:'book',content:'text',updatedAt:110}]);
  mockValues.set('library.memos.v1','[{"bookUrl":"book","content":"","updatedAt":111}]');
  await restoreLegacyBackup(input,appStorage,{});
  expect(current().showBookMemo).toBe(true);
  expect(JSON.parse(String(mockValues.get('library.memos.v1')))).toEqual([{bookUrl:'book',content:'',updatedAt:111},{bookUrl:'file',content:'text',updatedAt:110}]);
});
