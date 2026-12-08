export type Member = { id:string; name:string; email:string; role:'Admin'|'Member'; joinedAt:string; leftAt?:string };
export type Stop = { id:string; name:string; arrival:string; departure:string; duration:string; notes:string };
export type Segment = { id:string; mode:string };
export type Split = { memberId:string; amount:number };
export type Expense = { id:string; title:string; amount:number; category:string; date:string; paidBy:string; splits:Split[]; createdAt:string };
export type Trip = { id:string; name:string; origin:string; destination:string; startDate:string; endDate:string; currency:string; members:Member[]; stops:Stop[]; segments:Segment[]; expenses:Expense[]; closed:boolean; budget:number };
