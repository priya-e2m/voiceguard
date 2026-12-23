import {describe,it,expect} from 'vitest';
import {readdirSync,readFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import ts from 'typescript';

function sourceFiles(dir:string):string[]{
  return readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const p=join(dir,e.name);
    if(e.isDirectory())return ['__tests__','seed'].includes(e.name)?[]:sourceFiles(p);
    return /\.tsx?$/.test(e.name)&&! /\.(test|spec)\.tsx?$/.test(e.name)?[p]:[];
  });
}
const entityKeys=new Set(['client_id','draft_id','guide_id','rule_id','original_text','suggested_fix','brand_voice','embedding','score_trend','version_number']);
function entityLiteral(node:ts.Expression):boolean{
  if(ts.isArrayLiteralExpression(node))return node.elements.some(e=>ts.isExpression(e)&&entityLiteral(e));
  if(!ts.isObjectLiteralExpression(node))return false;
  const keys=node.properties.filter(ts.isPropertyAssignment).map(p=>p.name.getText().replace(/['"]/g,''));
  return keys.some(k=>entityKeys.has(k)) || (keys.includes('id')&&keys.some(k=>['name','title','status','content','pattern'].includes(k)));
}
describe('live data boundary',()=>{
  it('rejects static domain entities and mock imports in application source',()=>{
    const errors:string[]=[];
    for(const file of sourceFiles('src')){
      const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
      for(const stmt of source.statements){
        const fail=()=>errors.push(relative('.',file)+':'+(source.getLineAndCharacterOfPosition(stmt.getStart()).line+1));
        if(ts.isImportDeclaration(stmt)&&/\/(fixtures?|mocks?|sample)(\/|\.|$)/i.test(stmt.moduleSpecifier.getText()))fail();
        if(ts.isVariableStatement(stmt))for(const d of stmt.declarationList.declarations)
          if(d.initializer&&entityLiteral(d.initializer))fail();
      }
    }
    expect(errors).toEqual([]);
  });
});
