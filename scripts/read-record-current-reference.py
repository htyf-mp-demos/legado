"""Replay frozen inputs using the current upstream Kotlin merge, duration, author decoder and DAO SQL.
Room annotations, Android UI, file paths and application lifecycle are outside this JVM fixture.
"""
import argparse, hashlib, json, pathlib, re, sqlite3, subprocess, tempfile
P = pathlib.Path
parser = argparse.ArgumentParser(description=__doc__)
for name in ['source-root', 'gson', 'icu', 'kotlinc', 'output']:
    parser.add_argument('--'+name, type=P, required=True)
args = parser.parse_args()
src = args.source_root/'app/src/main/java/io/legado/app'
fixtures = P(__file__).resolve().parents[1]/'__tests__/fixtures'
frozen = json.loads((fixtures/'readRecords.native.json').read_text())
failures = json.loads((fixtures/'nativeRestoreFailure.native.json').read_text())['cases']
files = {}
def source(path):
    text = (src/path).read_text()
    files[path] = hashlib.sha256(text.encode()).hexdigest()
    return text

entity = source('data/entities/ReadRecord.kt')
merge = source('data/entities/ReadRecordMerge.kt')
dao = source('data/dao/ReadRecordDao.kt')
activity = source('ui/about/ReadRecordActivity.kt')
restore = source('help/storage/Restore.kt')
assert 'if (readRecord.deviceId.isBlank())' in restore
assert 'readRecord.copy(deviceId = androidId)' in restore
assert 'restoredRecord.deviceId == androidId' in restore
code = '''package io.legado.app.data.entities
import com.google.gson.*
import com.ibm.icu.text.Collator
import com.ibm.icu.util.ULocale
import java.util.Locale
import java.lang.reflect.Type
import com.google.gson.reflect.TypeToken
val GSON = GsonBuilder().registerTypeAdapter(String::class.java,StringJsonDeserializer()).create()
'''
gson = source('utils/GsonExtensions.kt')
for start in ['class StringJsonDeserializer', 'inline fun <reified T> Gson.fromJsonArray(json:']:
    i=gson.index(start)
    code += gson[i:gson.index('\n}',i)+2]+'\n'
code += re.sub(r'@ColumnInfo\([^\n]*\)\n','',entity[entity.index('data class ReadRecord('):entity.index('fun ReadRecord.updateSnapshot')])
code += entity[entity.index('internal object ReadRecordAuthors'):]
code += '\n'+merge[merge.index('internal fun mergeRestoredReadRecord'):]
code += '\n'+activity[activity.index('internal fun formatDuring'):activity.index('class ReadRecordActivity')]
code += r'''
fun main(args:Array<String>) {
 val input=JsonParser.parseString(java.io.File(args[0]).readText()).asJsonObject
 val zh=Collator.getInstance(ULocale.SIMPLIFIED_CHINESE)
 val local=Collator.getInstance(Locale.US)
 val database=input["queries"].asJsonArray.map { v ->
   val q=v.asJsonObject
   val result=q["rows"].asJsonArray.map { it.asJsonObject }
    .sortedWith { a,b -> local.compare(a["bookName"].asString,b["bookName"].asString).takeIf{it!=0}?:local.compare(a["author"].asString,b["author"].asString) }
   when(q["sort"].asString) {
    "duration" -> result.sortedByDescending { it["readTime"].asLong }
    "recent" -> result.sortedByDescending { it["lastRead"].asLong }
    else -> result.sortedWith { a,b -> zh.compare(a["bookName"].asString,b["bookName"].asString).takeIf{it!=0}?:zh.compare(ReadRecordAuthors.display(a["author"].asString),ReadRecordAuthors.display(b["author"].asString)) }
   }
 }
 val restore=input["restore"].asJsonArray.map { v ->
   val q=v.asJsonObject
   val own=q["ownDeviceId"].asString
   val rows=linkedMapOf<Triple<String,String,String>,ReadRecord>()
   fun key(r:ReadRecord)=Triple(r.deviceId,r.bookName,r.author)
   for (raw in q["current"].asJsonArray) {
     val r=GSON.fromJson(raw,ReadRecord::class.java)
     rows[key(r)]=r
   }
   val attempt=runCatching {
     for(raw in q["incoming"].asJsonArray) {
       val rec=GSON.fromJson(raw,ReadRecord::class.java)
       val r=if(rec.deviceId.isBlank())rec.copy(deviceId=own) else rec.copy()
       val saved=mergeRestoredReadRecord(rows[key(r)],r,r.deviceId==own).withDisplayMetadata()
       rows[key(r)]=saved
     }
   }
   mapOf("failed" to attempt.isFailure,"rows" to rows.values.map {
     mapOf("deviceId" to it.deviceId,"bookName" to it.bookName,"author" to it.author,"readTime" to it.readTime,"lastRead" to it.lastRead)
   })
 }
 val duration=input["times"].asJsonArray.flatMap { value ->
   listOf(true,false).flatMap { days -> listOf(true,false).map { seconds ->
     mapOf("value" to value.asString,"days" to days,"seconds" to seconds,"expected" to formatDuring(value.asLong,days,seconds))
   } }
 }
 println(GSON.toJson(mapOf("database" to database,"restore" to restore,"duration" to duration)))
}
'''
db=sqlite3.connect(':memory:')
db.row_factory=sqlite3.Row
db.create_collation('localized',lambda a,b:(a>b)-(a<b))
db.execute('create table readRecord(deviceId,bookName,author,readTime integer,lastRead integer,displayBookName,displayAuthor,lastChapterTitle,lastChapterIndex,lastChapterPos,coverUrl,primary key(deviceId,bookName,author))')
def sql(method):
    block=dao[:dao.index(method)]
    return re.findall('"""(.*?)"""',block,re.S)[-1]
search=sql('fun search(')
all_rows=sql('val allShow')
delete_by_book=re.search(r'@Query\("([^"]+)"\)\s+fun deleteByBook',dao).group(1)
deletions=[]
queries=[]
for case in frozen['database']:
    db.execute('delete from readRecord')
    for r in case['rows']:
        db.execute('insert into readRecord values(:deviceId,:bookName,:author,:readTime,:lastRead,:bookName,:author,null,-1,0,null)',r)
    key=case['query']
    result=db.execute(search if key.strip() else all_rows,{'searchKey':key})
    queries.append({'sort':case['sort'],'rows':[{k:r[k] for k in ['bookName','author','readTime','lastRead']} for r in result]})
    target=next((r for r in case['rows'] if r['bookName']==case['deleteName']),None)
    author=target['author'] if target else ''
    db.execute(delete_by_book,{'bookName':case['deleteName'],'author':author})
    deletions.append({'author':author,'remaining':[r[0] for r in db.execute('select rowid-1 from readRecord order by rowid')]})
with tempfile.TemporaryDirectory() as temp:
    root=P(temp)
    (root/'Runner.kt').write_text(code)
    (root/'inputs.json').write_text(json.dumps({'queries':queries,'times':[d['value'] for d in frozen['duration']],'restore':frozen['restore']+failures}))
    cp=str(args.gson)+':'+str(args.icu)
    subprocess.run([args.kotlinc,root/'Runner.kt','-cp',cp,'-include-runtime','-d',root/'runner.jar'],check=True)
    result=json.loads(subprocess.check_output(['java','-cp',str(root/'runner.jar')+':'+cp,'io.legado.app.data.entities.RunnerKt',root/'inputs.json']))
result['failures']=result['restore'][len(frozen['restore']):]
result['restore']=result['restore'][:len(frozen['restore'])]
result['deletions']=deletions
result['sources']=files
result['libraries']={name:hashlib.sha256(path.read_bytes()).hexdigest() for name,path in [('gson',args.gson),('icu',args.icu)]}
args.output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
print({k:len(v) for k,v in result.items()})
