"use client";

import React, { useEffect, useState } from "react";
import Demo from "./outreach-fixture";
import "./workspace.css";

type View = "overview" | "tracker" | "outreach" | "activity";
type IconName = "overview" | "tracker" | "outreach" | "activity" | "logo" | "arrow" | "logout" | "check" | "shield";
const paths: Record<IconName,string> = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  tracker: "M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v3h4v-3",
  outreach: "M3 5h18v14H3z M3 6l9 7 9-7",
  activity: "M3 12h4l3-7 4 14 3-7h4",
  logo: "M6 5v14 M18 5l-8 7 8 7 M6 12h4",
  arrow: "M4 12h15 M13 6l6 6-6 6",
  logout: "M10 4H4v16h6 M9 12h11 M16 8l4 4-4 4",
  check: "M4 12l5 5L20 6",
  shield: "M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z M9 12l2 2 4-4",
};
function Icon({name,size=19}:{name:IconName;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
const views: {key:View; label:string}[] = [{key:"overview",label:"Overview"},{key:"tracker",label:"Job tracker"},{key:"outreach",label:"Outreach"},{key:"activity",label:"Activity"}];
const samples = [
  {company:"Vidco", initials:"V", role:"Software Internship", location:"Remote · Türkiye", status:"Draft ready", tint:"purple"},
  {company:"Atlas Labs", initials:"A", role:"Junior Data Engineer", location:"Hybrid · Istanbul", status:"Saved", tint:"blue"},
  {company:"Northstar AI", initials:"N", role:"Machine Learning Intern", location:"Remote", status:"Researching", tint:"green"}
];
const seedActivity = [
  {id:1, title:"Outreach draft prepared for Vidco", sub:"Based on two published sources", time:"Sample", icon:"outreach" as IconName},
  {id:2, title:"Northstar AI added to your tracker", sub:"Machine Learning Intern", time:"Sample", icon:"tracker" as IconName},
  {id:3, title:"Career preferences recorded", sub:"AI and data roles · Remote or hybrid", time:"Sample", icon:"check" as IconName},
];
function Brand(){return <span className="kw-brand"><span className="kw-logo"><Icon name="logo" size={22}/></span>Karera<span className="kw-brand-point">.</span></span>;}
function readSession(){try {return sessionStorage.getItem("karera-demo-session")==="active";} catch{return false;}}
export default function Workspace() {
  const [signedIn,setSignedIn]=useState<boolean | null>(null);
  const [view,setView]=useState<View>("overview");
  const [tracker,setTracker]=useState(samples);
  const [activity,setActivity]=useState(seedActivity);
  const [filter,setFilter]=useState("All");
  useEffect(()=>{setSignedIn(readSession());},[]);
  useEffect(()=>{if(signedIn===null)return;try {if(signedIn) sessionStorage.setItem("karera-demo-session","active"); else sessionStorage.removeItem("karera-demo-session");} catch {}},[signedIn]);
  function go(next:View){setView(next); window.scrollTo(0,0);}
  function event(title:string,sub:string,icon:IconName){setActivity(current=>[{id:(current[0]?.id??0)+1,title,sub,time:"Just now",icon},...current]);}
  function signOut(){setSignedIn(false);setView("overview");setTracker(samples);setActivity(seedActivity);setFilter("All");window.scrollTo(0,0);}
  function updateStatus(company:string,status:string){const item=tracker.find(row=>row.company===company);if(item?.status===status)return;setTracker(current=>current.map(row=>row.company===company?{...row,status}:row));event(company+" moved to "+status,item?.role??"Job tracker","tracker");}
  function openDraft(){event("Vidco draft opened","Review sources before approving the simulated send","outreach");go("outreach");}
  if(!signedIn) return <main className="kw kw-signin">
    <section className="kw-welcome">
      <Brand/>
      <div className="kw-welcome-main">
        <div className="kw-kicker"><span/> CAREER WORKSPACE</div>
        <h1>Your next move,<br/>well prepared.</h1>
        <p>Track opportunities, research companies, and review personalized outreach before it leaves your workspace.</p>
        <div className="kw-pitch-flow">
          <span><Icon name="tracker"/> Track roles</span><span><Icon name="outreach"/> Draft outreach</span><span><Icon name="shield"/> Stay in control</span>
        </div>
      </div>
      <small>Built for thoughtful career exploration.</small>
    </section>
    <section className="kw-signin-side" aria-labelledby="kw-signin-heading">
      <div className="kw-signin-box">
        <span className="kw-chip"><span/> INTERACTIVE CLASS DEMO</span>
        <h2 id="kw-signin-heading">Sign in to Karera</h2>
        <p>Explore a preloaded career workspace. No account or password needed.</p>
        <div className="kw-example-account"><span className="kw-avatar">AD</span><span><strong>Alex Deniz</strong><small>Sample candidate account</small></span><Icon name="shield"/></div>
        <button type="button" className="kw-primary kw-signin-button" onClick={()=>{setSignedIn(true);go("overview");}}>Demo sign-in <Icon name="arrow" size={18}/></button>
        <p className="kw-form-note">Uses sample data. No real emails are sent.</p>
      </div>
    </section>
  </main>;

  const draftCount=tracker.filter(item=>item.status==="Draft ready").length;
  const researchingCount=tracker.filter(item=>item.status==="Researching").length;
  const filtered=filter==="All"?tracker:tracker.filter(item=>item.status===filter);
  const statusClass=(status:string)=>"kw-status "+(status==="Draft ready"?"kw-status-ready":status==="Researching"?"kw-status-search":"");
  function trackerTable(editable:boolean){
    return <div className="kw-table-wrap"><table className="kw-table"><thead><tr><th scope="col">Company / role</th><th scope="col">Location</th><th scope="col">Status</th>{!editable&&<th scope="col"><span className="kw-sr-only">Action</span></th>}</tr></thead><tbody>{(editable?filtered:tracker).map(item=><tr key={item.company}><td><div className="kw-company"><span className={"kw-company-icon kw-"+item.tint}>{item.initials}</span><span><strong>{item.company}</strong><small>{item.role}</small></span></div></td><td>{item.location}</td><td>{editable?<select className={statusClass(item.status)} aria-label={"Status for "+item.company} value={item.status} onChange={e=>updateStatus(item.company,e.target.value)}>{["Saved","Researching","Draft ready","Archived"].map(status=><option key={status}>{status}</option>)}</select>:<span className={statusClass(item.status)}>{item.status}</span>}</td>{!editable&&<td>{item.company==="Vidco"&&<button className="kw-text-button" type="button" onClick={openDraft}>View draft <Icon name="arrow" size={14}/></button>}</td>}</tr>)}</tbody></table>{editable&&filtered.length===0&&<p className="kw-empty">No opportunities in this stage.</p>}</div>;
  }
  function activityList(limit:number){
    return <ul className="kw-feed">{activity.slice(0,limit).map(item=><li key={item.id}><span className="kw-feed-icon"><Icon name={item.icon} size={16}/></span><span><strong>{item.title}</strong><small>{item.sub}</small></span><span className="kw-feed-time">{item.time}</span></li>)}</ul>;
  }
  return <div className="kw kw-app">
    <aside className="kw-sidebar">
      <Brand/>
      <div className="kw-nav-wrap"><div className="kw-nav-label">WORKSPACE</div><nav aria-label="Workspace">{views.map(item=><button type="button" key={item.key} aria-current={view===item.key?"page":undefined} onClick={()=>go(item.key)}><Icon name={item.key}/><span>{item.label}</span></button>)}</nav></div>
      <div className="kw-sidebar-end"><div className="kw-profile"><span className="kw-avatar">AD</span><span><strong>Alex Deniz</strong><small>Demo candidate</small></span></div><button type="button" className="kw-signout" onClick={signOut}><Icon name="logout"/> Sign out</button></div>
    </aside>
    <div className="kw-work">
      <header className="kw-topbar"><span>Workspace <span className="kw-slash">/</span> <strong>{views.find(item=>item.key===view)?.label}</strong></span><span className="kw-chip"><span/> SIMULATION MODE</span></header>
      <main id="kw-main" className="kw-main">
        {view==="overview"&&<><div className="kw-heading"><div><div className="kw-eyebrow">CAREER DASHBOARD</div><h1>Welcome back, Alex.</h1><p>Track what’s in progress and decide what you want to do next.</p></div><button type="button" className="kw-primary" onClick={openDraft}>Review outreach <Icon name="arrow" size={16}/></button></div>
        <div className="kw-stats">
          <article><span className="kw-stat-icon kw-purple"><Icon name="tracker"/></span><div><span>Tracked opportunities</span><strong>{tracker.length}</strong></div></article>
          <article><span className="kw-stat-icon kw-blue"><Icon name="activity"/></span><div><span>Researching</span><strong>{researchingCount}</strong></div></article>
          <article><span className="kw-stat-icon kw-green"><Icon name="outreach"/></span><div><span>Drafts ready</span><strong>{draftCount}</strong></div></article>
        </div>
        <div className="kw-overview-grid">
          <section className="kw-card"><div className="kw-card-head"><div><h2>Job pipeline</h2><p>Your example opportunities and their current stage.</p></div><button type="button" className="kw-text-button" onClick={()=>go("tracker")}>Open tracker <Icon name="arrow" size={14}/></button></div>{trackerTable(false)}</section>
          <section className="kw-next"><div className="kw-kicker"><span/> NEXT ACTION</div><h2>Review your Vidco draft.</h2><p>Compare the draft against the source links, make edits, and approve it before running a simulation.</p><button type="button" onClick={openDraft}>Open outreach <Icon name="arrow" size={16}/></button></section>
        </div>
        <section className="kw-card kw-activity-card"><div className="kw-card-head"><div><h2>Recent activity</h2><p>Sample history and changes from this session.</p></div><button type="button" className="kw-text-button" onClick={()=>go("activity")}>View activity <Icon name="arrow" size={14}/></button></div>{activityList(3)}</section></>}
        {view==="tracker"&&<><div className="kw-heading"><div><div className="kw-eyebrow">CAREER WORKSPACE</div><h1>Job tracker</h1><p>Browse sample opportunities and update where they sit in your pipeline.</p></div><button type="button" className="kw-primary" onClick={openDraft}>Review outreach <Icon name="arrow" size={16}/></button></div><section className="kw-card"><div className="kw-card-head kw-filter"><div><h2>Opportunities</h2><p>These examples aren’t verified vacancies.</p></div><label>Stage <select value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Saved","Researching","Draft ready","Archived"].map(status=><option key={status}>{status}</option>)}</select></label></div>{trackerTable(true)}</section></>}
        {view==="activity"&&<><div className="kw-heading"><div><div className="kw-eyebrow">CAREER WORKSPACE</div><h1>Activity</h1><p>See the workspace changes you’ve made in this demo session.</p></div></div><section className="kw-card"><div className="kw-card-head"><div><h2>Timeline</h2><p>Sample history is marked separately.</p></div></div>{activityList(activity.length)}</section></>}
        <section hidden={view!=="outreach"} className="kw-outreach" aria-label="Outreach workspace"><div className="kw-heading"><div><div className="kw-eyebrow">DRAFT REVIEW</div><h1>Outreach</h1><p>Read the evidence, edit the draft, and approve a simulated send.</p></div></div><Demo onReceipt={()=>event("Vidco simulated send recorded","1 simulated receipt · 0 emails sent","check")}/></section>
      </main>
    </div>
  </div>;
}
