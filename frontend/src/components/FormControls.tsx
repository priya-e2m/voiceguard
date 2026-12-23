import type {InputHTMLAttributes,ReactNode} from 'react';
export function FormCard({children}:{children:ReactNode}){
 return <section className="form-card">{children}</section>;
}
export function FormField({label,error,children}:{label:string;error?:string;children:ReactNode}){
 return <div className="form-field"><label><span className="form-label">{label}</span>{children}</label>
 {error&&<span className="field-error" role="alert">{error}</span>}</div>;
}
export function TextInput(props:InputHTMLAttributes<HTMLInputElement>){
 return <input className="form-input" {...props}/>;
}
export function CheckField({children,...props}:InputHTMLAttributes<HTMLInputElement>&{children:ReactNode}){
 return <label className="form-check"><input type="checkbox" {...props}/><span>{children}</span></label>;
}
