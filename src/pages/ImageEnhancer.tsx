// ─────────────────────────────────────────────────────────────────────────────
// BEFORE THIS WORKS — run this SQL in your Supabase SQL Editor:
//
//   alter table public.vault_entries  disable row level security;
//   alter table public.edit_settings  disable row level security;
//
//   create policy "anon can insert vault" on public.vault_entries
//     for insert to anon with check (true);
//   create policy "anon can read vault" on public.vault_entries
//     for select to anon using (true);
//   create policy "anon can insert settings" on public.edit_settings
//     for insert to anon with check (true);
//   create policy "anon can read settings" on public.edit_settings
//     for select to anon using (true);
//
//   -- Storage policies (run in SQL Editor):
//   create policy "anon upload" on storage.objects
//     for insert to anon with check (bucket_id = 'vault-images');
//   create policy "anon read" on storage.objects
//     for select to anon using (bucket_id = 'vault-images');
//
//   -- Also make the storage bucket PUBLIC:
//   -- Go to Storage → vault-images → Edit bucket → toggle Public ON
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useRef, useEffect, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Upload, Download, RotateCcw, Sun, Contrast, Droplets,
  Focus, Palette, Zap, Wand2, SlidersHorizontal, Layers, RefreshCw,
  Columns, Crop, Eraser, Type, RotateCw, Sliders, Check, X,
  FolderOpen, Trash2, Clock, AlertCircle, Send, Bot, Sparkles, HelpCircle
} from "lucide-react";

// ─── Environment Variable Safe Retrieval Helper ──────────────────────────────
const getEnv = (key: string): string => {
  try {
    if (typeof import.meta !== "undefined" && import.meta.env) {
      return (import.meta.env[key] || "") as string;
    }
  } catch (e) {}
  return "";
};

// ─── Lightweight Fluent REST Query Builder ───────────────────────────────────
class SupabaseQueryBuilder {
  private url: string;
  private headers: Record<string, string>;
  private selectCols: string = "*";
  private orderCol?: string;
  private orderAsc: boolean = false;
  private limitVal?: number;

  constructor(url: string, headers: Record<string, string>) {
    this.url = url;
    this.headers = headers;
  }

  select(columns: string = "*") {
    this.selectCols = columns;
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderCol = column;
    this.orderAsc = options?.ascending ?? false;
    return this;
  }

  limit(count: number) {
    this.limitVal = count;
    return this;
  }

  // Implementing custom promise-like thenable so TypeScript allows direct await call
  async then(onfulfilled?: (value: any) => any) {
    try {
      let queryUrl = `${this.url}?select=${encodeURIComponent(this.selectCols)}`;
      if (this.orderCol) {
        queryUrl += `&order=${this.orderCol}.${this.orderAsc ? "asc" : "desc"}`;
      }
      if (this.limitVal !== undefined) {
        queryUrl += `&limit=${this.limitVal}`;
      }

      const res = await fetch(queryUrl, { headers: this.headers });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      const result = { data, error: null };
      if (onfulfilled) return onfulfilled(result);
      return result;
    } catch (e: any) {
      const result = { data: null, error: e };
      if (onfulfilled) return onfulfilled(result);
      return result;
    }
  }
}

// ─── Lightweight REST-based Supabase Client ─────────────────────────────────
// Eliminates external build/bundling dependency issues completely.
class SupabaseRESTClient {
  private url: string;
  private key: string;

  constructor(url: string, key: string) {
    this.url = url.replace(/\/$/, ""); // Strip trailing slash to avoid Fetch errors
    this.key = key;
  }

  from(table: string) {
    const tableUrl = `${this.url}/rest/v1/${table}`;
    const headers = {
      "apikey": this.key,
      "Authorization": `Bearer ${this.key}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    };

    return {
      select: (columns: string = "*") => {
        return new SupabaseQueryBuilder(tableUrl, headers).select(columns);
      },
      insert: (obj: any) => {
        return {
          select: () => {
            return {
              single: async () => {
                try {
                  const res = await fetch(tableUrl, {
                    method: "POST",
                    headers,
                    body: JSON.stringify(obj)
                  });
                  if (!res.ok) throw new Error(await res.text());
                  const data = await res.json();
                  return { data: data[0] || data, error: null };
                } catch (e: any) {
                  return { data: null, error: e };
                }
              }
            };
          }
        };
      },
      delete: () => {
        return {
          eq: async (column: string, value: any) => {
            try {
              const res = await fetch(`${tableUrl}?${column}=eq.${encodeURIComponent(value)}`, {
                method: "DELETE",
                headers
              });
              if (!res.ok) throw new Error(await res.text());
              return { error: null };
            } catch (e: any) {
              return { error: e };
            }
          }
        };
      }
    };
  }

  get storage() {
    const storageUrl = `${this.url}/storage/v1`;
    const headers = {
      "apikey": this.key,
      "Authorization": `Bearer ${this.key}`
    };

    return {
      from: (bucket: string) => {
        return {
          upload: async (path: string, blob: Blob, options?: { contentType?: string }) => {
            try {
              const res = await fetch(`${storageUrl}/object/${bucket}/${path}`, {
                method: "POST",
                headers: {
                  ...headers,
                  "Content-Type": options?.contentType || blob.type
                },
                body: blob
              });
              if (!res.ok) throw new Error(await res.text());
              return { data: { path }, error: null };
            } catch (e: any) {
              return { data: null, error: e };
            }
          },
          getPublicUrl: (path: string) => {
            return {
              data: {
                publicUrl: `${storageUrl}/object/public/${bucket}/${path}`
              }
            };
          },
          remove: async (paths: string[]) => {
            try {
              const res = await fetch(`${storageUrl}/object/${bucket}`, {
                method: "DELETE",
                headers: {
                  ...headers,
                  "Content-Type": "application/json"
                },
                body: JSON.stringify({ prefixes: paths })
              });
              if (!res.ok) throw new Error(await res.text());
              return { data: paths, error: null };
            } catch (e: any) {
              return { data: null, error: e };
            }
          }
        };
      }
    };
  }
}

// ─── Inline Supabase Client Setup ────────────────────────────────────────────
const supabaseUrl = getEnv("VITE_SUPABASE_URL") || "https://placeholder-url.supabase.co";
const supabaseAnonKey = getEnv("VITE_SUPABASE_ANON_KEY") || "placeholder-key";

export const supabase = new SupabaseRESTClient(supabaseUrl, supabaseAnonKey);

// ─── Inline Shared Header Component ──────────────────────────────────────────
const Header = ({ title, subtitle }: { title: string; subtitle: string }) => {
  return (
    <header className="px-6 py-5 border-b border-border bg-card/40 backdrop-blur-md flex flex-col gap-1">
      <h1 className="text-xl font-bold tracking-tight text-foreground">{title}</h1>
      <p className="text-xs text-muted-foreground">{subtitle}</p>
    </header>
  );
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface Enhancement {
  id: string;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  enabled: boolean;
}

interface Adjustment {
  id: string;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  value: number;
  min: number;
  max: number;
  unit: string;
}

type AutoFilterPreset = "vivid" | "matte" | "dramatic" | "warm" | "cool";
type BgMode = "remove" | "blur" | "color";
interface CropRect { x: number; y: number; w: number; h: number; }

interface VaultEntry {
  id: string;
  dataUrl: string;
  label: string;
  timestamp: number;
  format: "png" | "jpg";
  storagePath?: string;
}

// ─── Groq API helper ─────────────────────────────────────────────────────────
const callGroq = async (prompt: string): Promise<string> => {
  const key = getEnv("VITE_GROQ_API_KEY");
  if (!key) throw new Error("VITE_GROQ_API_KEY is not set in your .env file.");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      max_tokens: 512,
      temperature: 0,
      messages: [
        {
          role: "system",
          content: "You are an image editing assistant. Always respond with ONLY a valid raw JSON object — no markdown, no backticks, no explanation whatsoever.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(`Groq error ${res.status}: ${err.error?.message ?? res.statusText}`);
  }

  const data = await res.json() as { choices: { message: { content: string } }[] };
  return data.choices[0]?.message?.content ?? "";
};

// ─── Cloudinary helpers ───────────────────────────────────────────────────────
const uploadToCloudinary = async (dataUrl: string): Promise<{ publicId: string; url: string }> => {
  const cloudName = getEnv("VITE_CLOUDINARY_CLOUD_NAME");
  const apiKey    = getEnv("VITE_CLOUDINARY_API_KEY");
  if (!cloudName || !apiKey) throw new Error("Cloudinary env vars missing");

  const res  = await fetch(dataUrl);
  const blob = await res.blob();

  const fd = new FormData();
  fd.append("file", blob);
  fd.append("api_key", apiKey);
  fd.append("upload_preset", "ml_default");
  fd.append("folder", "image-enhancer");

  const up = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: fd,
  });

  if (!up.ok) {
    const err = await up.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(`Cloudinary upload failed: ${err.error?.message ?? up.statusText}`);
  }

  const json = await up.json() as { public_id: string; secure_url: string };
  return { publicId: json.public_id, url: json.secure_url };
};

// ─── Pollinations AI helper (100% FREE, no key needed) ───────────────────────
const compositePollinationsObject = async (
  baseDataUrl: string,
  objectPrompt: string,
  positionHint: string
): Promise<string> => {
  const encoded = encodeURIComponent(`${objectPrompt}, white background, centered, product photo`);
  const seed = Math.floor(Math.random() * 9999);
  
  // Directly load from pollinations.ai - no CORS proxy needed as their CDN natively sends CORS headers!
  const pollinationsUrl = `https://image.pollinations.ai/prompt/${encoded}?width=300&height=300&nologo=true&seed=${seed}`;

  const [baseImg, objImg] = await Promise.all([
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Failed to load base image"));
      img.src = baseDataUrl;
    }),
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; 
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("AI generation timed out. Please try a different prompt or try again."));
      img.src = pollinationsUrl;
    }),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width  = baseImg.naturalWidth;
  canvas.height = baseImg.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(baseImg, 0, 0);

  const w = canvas.width; const h = canvas.height;
  const objSize = Math.round(Math.min(w, h) * 0.22);
  const hint = positionHint.toLowerCase();
  let x = Math.round(w / 2 - objSize / 2);
  let y = Math.round(h / 2 - objSize / 2);
  if (hint.includes("top"))    y = Math.round(h * 0.04);
  if (hint.includes("bottom")) y = Math.round(h * 0.74);
  if (hint.includes("left"))   x = Math.round(w * 0.04);
  if (hint.includes("right"))  x = Math.round(w * 0.74);

  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 3;
  ctx.drawImage(objImg, x, y, objSize, objSize);
  ctx.shadowColor = "transparent";

  return canvas.toDataURL("image/png", 0.95);
};

const buildFilterString = (adjustments: Adjustment[]): string => {
  const get = (id: string) => adjustments.find((a) => a.id === id)?.value ?? 0;
  const b = get("brightness") + 100;
  const c = get("contrast") + 100;
  const s = get("saturation") + 100;
  const noiseVal = get("noise");
  const noiseBlur = noiseVal >= 0 ? noiseVal / 25 : Math.abs(noiseVal) / 40;
  const sharpVal = get("sharpness");
  const clarityVal = get("clarity");
  let extra = `blur(${noiseBlur}px)`;
  if (sharpVal > 0) extra += ` contrast(${100 + sharpVal / 2}%)`;
  if (clarityVal < 0) extra += ` blur(${Math.abs(clarityVal) / 50}px) opacity(0.9)`;
  else if (clarityVal > 0) extra += ` contrast(${100 + clarityVal / 3}%) brightness(${100 + clarityVal / 20}%)`;
  return `brightness(${b}%) contrast(${c}%) saturate(${s}%) ${extra}`;
};

const getAutoFilterString = (p: AutoFilterPreset) => ({
  vivid:    "saturate(140%) contrast(110%) brightness(105%)",
  matte:    "saturate(80%) contrast(90%) brightness(108%) sepia(10%)",
  dramatic: "contrast(140%) saturate(110%) brightness(90%) grayscale(10%)",
  warm:     "sepia(30%) saturate(130%) brightness(108%) hue-rotate(-10deg)",
  cool:     "hue-rotate(20deg) saturate(110%) brightness(105%) contrast(105%)",
}[p]);

// ─── Professional BG removal ──────────────────────────────────────────────────
const applyProfessionalBgRemoval = (
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  tolerance: number, feather: number,
  mode: BgMode, bgColor: string, bgBlurAmount: number
) => {
  const imageData = ctx.getImageData(0, 0, w, h);
  const px = imageData.data;
  const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  const f = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const rgbToLab = (r: number, g: number, b: number) => {
    const lr = lin(r); const lg = lin(g); const lb = lin(b);
    const X = lr*0.4124564+lg*0.3575761+lb*0.1804375;
    const Y = lr*0.2126729+lg*0.7151522+lb*0.0721750;
    const Z = lr*0.0193339+lg*0.1191920+lb*0.9503041;
    const fx=f(X/0.95047); const fy=f(Y); const fz=f(Z/1.08883);
    return [116*fy-16, 500*(fx-fy), 200*(fy-fz)];
  };
  const labDist = (i: number, L2: number, a2: number, b2: number) => {
    const [L1,a1,b1] = rgbToLab(px[i], px[i+1], px[i+2]);
    return Math.sqrt((L1-L2)**2+(a1-a2)**2+(b1-b2)**2);
  };
  const edgeSamples: [number,number,number][] = [];
  for (let x=0;x<w;x++) { const ti=x*4; const bi=((h-1)*w+x)*4; edgeSamples.push([px[ti],px[ti+1],px[ti+2]],[px[bi],px[bi+1],px[bi+2]]); }
  for (let y=0;y<h;y++) { const li=(y*w)*4; const ri=(y*w+(w-1))*4; edgeSamples.push([px[li],px[li+1],px[li+2]],[px[ri],px[ri+1],px[ri+2]]); }
  const ch0=edgeSamples.map(s=>s[0]).sort((a,b)=>a-b);
  const ch1=edgeSamples.map(s=>s[1]).sort((a,b)=>a-b);
  const ch2=edgeSamples.map(s=>s[2]).sort((a,b)=>a-b);
  const mid=Math.floor(edgeSamples.length/2);
  const [seedL,seedA,seedBLab]=rgbToLab(ch0[mid],ch1[mid],ch2[mid]);
  const tol=tolerance*0.8;
  const isBg=new Uint8Array(w*h); const visited=new Uint8Array(w*h); const queue:number[]=[];
  const enqueue=(x:number,y:number)=>{const idx=y*w+x;if(visited[idx])return;if(labDist(idx*4,seedL,seedA,seedBLab)<=tol){visited[idx]=1;isBg[idx]=1;queue.push(x,y);}};
  for(let x=0;x<w;x++){enqueue(x,0);enqueue(x,h-1);} for(let y=0;y<h;y++){enqueue(0,y);enqueue(w-1,y);}
  let qi=0; while(qi<queue.length){const cx=queue[qi++];const cy=queue[qi++];for(const[nx,ny]of[[cx-1,cy],[cx+1,cy],[cx,cy-1],[cx,cy+1]])if(nx>=0&&nx<w&&ny>=0&&ny<h)enqueue(nx,ny);}
  const dist=new Float32Array(w*h).fill(Infinity); const fq:number[]=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const idx=y*w+x;if(!isBg[idx]){const onB=[[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([nx,ny])=>nx>=0&&nx<w&&ny>=0&&ny<h&&isBg[ny*w+nx]);if(onB){dist[idx]=0;fq.push(x,y);}}}
  let fi=0; while(fi<fq.length){const fx=fq[fi++];const fy=fq[fi++];const fd=dist[fy*w+fx];for(const[nx,ny]of[[fx-1,fy],[fx+1,fy],[fx,fy-1],[fx,fy+1]]){if(nx<0||nx>=w||ny<0||ny>=h)continue;const ni=ny*w+nx;if(!isBg[ni]&&fd+1<dist[ni]){dist[ni]=fd+1;fq.push(nx,ny);}}}
  const fp=Math.max(1,feather);
  if(mode==="remove"){for(let i=0;i<w*h;i++){if(isBg[i])px[i*4+3]=0;else if(dist[i]<fp)px[i*4+3]=Math.round((dist[i]/fp)*255);}}
  else if(mode==="blur"){const tmp=document.createElement("canvas");tmp.width=w;tmp.height=h;const tc=tmp.getContext("2d")!;tc.filter=`blur(${bgBlurAmount}px)`;tc.drawImage(ctx.canvas,0,0);tc.filter="none";const bl=tc.getImageData(0,0,w,h).data;for(let i=0;i<w*h;i++){const pi=i*4;if(isBg[i]){px[pi]=bl[pi];px[pi+1]=bl[pi+1];px[pi+2]=bl[pi+2];}else if(dist[i]<fp){const t=dist[i]/fp;px[pi]=Math.round(bl[pi]*(1-t)+px[pi]*t);px[pi+1]=Math.round(bl[pi+1]*(1-t)+px[pi+1]*t);px[pi+2]=Math.round(bl[pi+2]*(1-t)+px[pi+2]*t);}}}
  else{const hx=bgColor.replace("#","");const cr=parseInt(hx.slice(0,2),16),cg=parseInt(hx.slice(2,4),16),cb=parseInt(hx.slice(4,6),16);for(let i=0;i<w*h;i++){const pi=i*4;if(isBg[i]){px[pi]=cr;px[pi+1]=cg;px[pi+2]=cb;px[pi+3]=255;}else if(dist[i]<fp){const t=dist[i]/fp;px[pi]=Math.round(cr*(1-t)+px[pi]*t);px[pi+1]=Math.round(cg*(1-t)+px[pi+1]*t);px[pi+2]=Math.round(cb*(1-t)+px[pi+2]*t);}}}
  ctx.putImageData(imageData,0,0);
};

// ─── CropOverlay ─────────────────────────────────────────────────────────────
interface CropOverlayProps {
  onConfirm: (rect: CropRect) => void;
  onCancel: () => void;
  committed: CropRect | null;
  imgEl: HTMLImageElement | null;
}

const CropOverlay: React.FC<CropOverlayProps> = ({ onConfirm, onCancel, committed, imgEl }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const isDragging   = useRef(false);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const getImgRect = useCallback((): { left: number; top: number; width: number; height: number } | null => {
    if (!imgEl || !containerRef.current) return null;
    const b = containerRef.current.getBoundingClientRect();
    const nw = imgEl.naturalWidth; const nh = imgEl.naturalHeight;
    if (!nw || !nh) return null;
    const scale = Math.min(b.width/nw, b.height/nh);
    return { left:(b.width-nw*scale)/2, top:(b.height-nh*scale)/2, width:nw*scale, height:nh*scale };
  }, [imgEl]);

  useEffect(() => {
    if (!committed) return;
    const ir = getImgRect(); if (!ir) return;
    setRect({ x:ir.left+committed.x*ir.width, y:ir.top+committed.y*ir.height, w:committed.w*ir.width, h:committed.h*ir.height });
  }, []); // eslint-disable-line

  const getClampedPos = (e: React.MouseEvent | MouseEvent) => {
    if (!containerRef.current) return {x:0,y:0};
    const b = containerRef.current.getBoundingClientRect();
    const ir = getImgRect();
    const rx = e.clientX-b.left; const ry = e.clientY-b.top;
    if (!ir) return {x:rx,y:ry};
    return {x:Math.max(ir.left,Math.min(rx,ir.left+ir.width)),y:Math.max(ir.top,Math.min(ry,ir.top+ir.height))};
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const pos=getClampedPos(e); dragStartRef.current=pos; isDragging.current=true;
    setRect({x:pos.x,y:pos.y,w:0,h:0});
  };

  useEffect(() => {
    const onMove=(e:MouseEvent)=>{if(!isDragging.current||!dragStartRef.current)return;const pos=getClampedPos(e);const sx=dragStartRef.current.x;const sy=dragStartRef.current.y;setRect({x:Math.min(pos.x,sx),y:Math.min(pos.y,sy),w:Math.abs(pos.x-sx),h:Math.abs(pos.y-sy)});};
    const onUp=()=>{isDragging.current=false;};
    window.addEventListener("mousemove",onMove); window.addEventListener("mouseup",onUp);
    return ()=>{window.removeEventListener("mousemove",onMove);window.removeEventListener("mouseup",onUp);};
  }, [getImgRect]); // eslint-disable-line

  const handleConfirm = () => {
    if (!rect||rect.w<8||rect.h<8) return;
    const ir=getImgRect(); if (!ir) return;
    const nx=Math.max(0,(rect.x-ir.left)/ir.width);
    const ny=Math.max(0,(rect.y-ir.top)/ir.height);
    onConfirm({x:nx,y:ny,w:Math.min(1-nx,rect.w/ir.width),h:Math.min(1-ny,rect.h/ir.height)});
  };

  const ir = getImgRect();
  return (
    <div ref={containerRef} className="absolute inset-0 select-none" style={{cursor:"crosshair",zIndex:20}} onMouseDown={handleMouseDown}>
      {rect && rect.w>4 && rect.h>4 && (
        <>
          <div className="absolute bg-black/55 pointer-events-none" style={{left:0,top:0,right:0,height:rect.y}}/>
          <div className="absolute bg-black/55 pointer-events-none" style={{left:0,top:rect.y+rect.h,right:0,bottom:0}}/>
          <div className="absolute bg-black/55 pointer-events-none" style={{left:0,top:rect.y,width:rect.x,height:rect.h}}/>
          <div className="absolute bg-black/55 pointer-events-none" style={{left:rect.x+rect.w,top:rect.y,right:0,height:rect.h}}/>
          <div className="absolute pointer-events-none" style={{left:rect.x,top:rect.y,width:rect.w,height:rect.h,border:"2px solid rgba(255,255,255,0.9)",boxShadow:"0 0 0 1px rgba(0,0,0,0.35)"}}>
            <div className="absolute inset-0 pointer-events-none">
              {[33.33,66.66].map(p=><div key={`h${p}`} className="absolute left-0 right-0 border-t border-white/25" style={{top:`${p}%`}}/>)}
              {[33.33,66.66].map(p=><div key={`v${p}`} className="absolute top-0 bottom-0 border-l border-white/25" style={{left:`${p}%`}}/>)}
            </div>
            {[{top:-5,left:-5},{top:-5,right:-5},{bottom:-5,left:-5},{bottom:-5,right:-5}].map((s,i)=>(
              <div key={i} className="absolute w-3.5 h-3.5 bg-white rounded-sm border-2 border-primary shadow-md" style={s}/>
            ))}
            {ir && <div className="absolute -top-7 left-0 bg-black/75 backdrop-blur-sm text-white text-[10px] font-mono px-2 py-0.5 rounded-md whitespace-nowrap">{Math.round((rect.w/ir.width)*100)}% × {Math.round((rect.h/ir.height)*100)}%</div>}
          </div>
        </>
      )}
      {ir && <div className="absolute pointer-events-none border border-dashed border-white/20 rounded" style={{left:ir.left,top:ir.top,width:ir.width,height:ir.height}}/>}
      {(!rect||rect.w<4||rect.h<4) && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="bg-black/65 backdrop-blur-sm text-white text-sm font-medium px-4 py-2 rounded-xl border border-white/20 flex items-center gap-2">
            <Crop className="w-4 h-4"/> Drag on the image to select crop area
          </div>
        </div>
      )}
      <div className="absolute bottom-3 right-3 flex gap-2" onMouseDown={e=>e.stopPropagation()}>
        <button onClick={()=>{setRect(null);onConfirm({x:0,y:0,w:1,h:1});}} className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-black/65 backdrop-blur-sm text-white rounded-lg border border-white/20 hover:bg-black/85 transition-colors"><RotateCcw className="w-3 h-3"/> Reset</button>
        <button onClick={onCancel} className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-black/65 backdrop-blur-sm text-white rounded-lg border border-white/20 hover:bg-red-500/80 transition-colors"><X className="w-3 h-3"/> Cancel</button>
        <button onClick={handleConfirm} className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors shadow-lg"><Check className="w-3 h-3"/> Apply Crop</button>
      </div>
    </div>
  );
};

// ─── Vault Panel ─────────────────────────────────────────────────────────────
interface VaultPanelProps {
  entries: VaultEntry[];
  onDownload: (entry: VaultEntry) => void;
  onDelete: (id: string) => void;
}

const VaultPanel: React.FC<VaultPanelProps> = ({ entries, onDownload, onDelete }) => {
  const fmt = (ts: number) => {
    const d=new Date(ts);
    return d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})+" · "+d.toLocaleDateString([],{month:"short",day:"numeric"});
  };
  if (entries.length===0) return (
    <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
      <div className="p-4 bg-muted rounded-2xl"><FolderOpen className="w-8 h-8 text-muted-foreground"/></div>
      <p className="text-sm font-medium text-muted-foreground">No finalized images yet</p>
      <p className="text-xs text-muted-foreground/70">Click "Finalize Full-Res" to save an image here</p>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-4">
      {entries.map(entry=>(
        <div key={entry.id} className="group relative bg-card border border-border rounded-xl overflow-hidden transition-all duration-200 hover:border-primary/50 hover:shadow-lg hover:-translate-y-0.5">
          <div className="relative aspect-video bg-muted overflow-hidden">
            <img src={entry.dataUrl} alt={entry.label} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"/>
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0 opacity-0 group-hover:opacity-100 transition-opacity duration-200"/>
            <div className="absolute top-2 left-2"><span className="text-[9px] font-bold uppercase tracking-wider bg-black/55 backdrop-blur-sm text-white/90 px-2 py-0.5 rounded-md border border-white/10">{entry.format}</span></div>
            <div className="absolute bottom-0 left-0 right-0 flex gap-2 p-2.5 translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-200">
              <button onClick={()=>onDownload(entry)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold rounded-lg bg-white text-gray-900 hover:bg-primary hover:text-white transition-colors duration-150 shadow-md"><Download className="w-3.5 h-3.5"/> Download</button>
              <button onClick={()=>onDelete(entry.id)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold rounded-lg bg-white text-red-500 hover:bg-red-500 hover:text-white transition-colors duration-150 shadow-md"><Trash2 className="w-3.5 h-3.5"/> Remove</button>
            </div>
          </div>
          <div className="px-3 py-2.5 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground truncate leading-tight">{entry.label}</p>
            <div className="flex items-center gap-1 shrink-0"><Clock className="w-2.5 h-2.5 text-muted-foreground"/><span className="text-[10px] text-muted-foreground whitespace-nowrap">{fmt(entry.timestamp)}</span></div>
          </div>
        </div>
      ))}
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────
export const ImageEnhancer = () => {
  const [selectedImage, setSelectedImage]          = useState<string | null>(null);
  const [isProcessing, setIsProcessing]            = useState(false);
  const [showComparison, setShowComparison]        = useState(false);
  const [exportFormat, setExportFormat]            = useState<"image/png" | "image/jpeg">("image/png");
  const [enhancedImageData, setEnhancedImageData] = useState<string | null>(null);
  const [livePreviewData, setLivePreviewData]     = useState<string | null>(null);
  const [saveError, setSaveError]                  = useState<string | null>(null);

  // Connection warning details
  const [envWarning, setEnvWarning]                = useState<string | null>(null);

  // Track AI-specific errors separately
  const [aiError, setAiError] = useState<string | null>(null);

  const imagePreviewRef = useRef<HTMLImageElement>(null);
  const sourceImgRef    = useRef<HTMLImageElement | null>(null);

  const [vault, setVault]         = useState<VaultEntry[]>([]);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [editLabel, setEditLabel] = useState("Edit 1");

  const [isCropMode, setIsCropMode] = useState(false);
  const [cropRect, setCropRect]     = useState<CropRect | null>(null);

  const [enhancements, setEnhancements] = useState<Enhancement[]>([
    { id:"smartcrop",   name:"Smart Crop",         icon:Crop,      description:"Draw a precise crop region on the image",          enabled:false },
    { id:"bgremove",    name:"Background Removal", icon:Eraser,   description:"Professional subject extraction with smooth edges", enabled:false },
    { id:"textoverlay", name:"Text Overlay",       icon:Type,      description:"Stamp a news headline onto the frame",             enabled:false },
    { id:"rotation",    name:"Rotate",             icon:RotateCw, description:"Straighten or freely rotate the frame",             enabled:false },
    { id:"autofilter",  name:"Auto-Filter",         icon:Sliders,  description:"Apply a cinematic look preset",                     enabled:false },
  ]);

  const [adjustments, setAdjustments] = useState<Adjustment[]>([
    { id:"brightness", name:"Brightness",      icon:Sun,      value:0, min:-100, max:100, unit:"" },
    { id:"contrast",   name:"Contrast",         icon:Contrast, value:0, min:-100, max:100, unit:"" },
    { id:"saturation", name:"Saturation",      icon:Palette,  value:0, min:-100, max:100, unit:"" },
    { id:"sharpness",  name:"Sharpness",        icon:Focus,    value:0, min:0,    max:100, unit:"" },
    { id:"noise",      name:"Noise Reduction", icon:Droplets, value:0, min:-100, max:100, unit:"" },
    { id:"clarity",    name:"Clarity",          icon:Layers,   value:0, min:-100, max:100, unit:"" },
  ]);

  const [bgTolerance, setBgTolerance] = useState(35);
  const [bgFeather,   setBgFeather]   = useState(8);
  const [bgMode,      setBgMode]      = useState<BgMode>("remove");
  const [bgReplColor, setBgReplColor] = useState("#ffffff");
  const [bgBlurAmt,   setBgBlurAmt]   = useState(12);

  const [overlayText,      setOverlayText]      = useState("BREAKING NEWS");
  const [overlayFontSize,  setOverlayFontSize]  = useState(48);
  const [overlayColor,     setOverlayColor]     = useState("#ffffff");
  const [overlayOpacity,   setOverlayOpacity]   = useState(90);
  const [overlayPosX,      setOverlayPosX]      = useState(50);
  const [overlayPosY,      setOverlayPosY]      = useState(90);
  const [rotationAngle,    setRotationAngle]    = useState(0);
  const [autoFilterPreset, setAutoFilterPreset] = useState<AutoFilterPreset>("vivid");

  // ── AI Chat State ──────────────────────────────────────────────────────────
  const [aiPrompt, setAiPrompt]       = useState("");
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [isUploading, setIsUploading]   = useState(false);
  const cloudinaryPublicIdRef           = useRef<string | null>(null);

  // Chat history shown in the UI
  interface ChatMsg { role: "user" | "assistant"; text: string; }
  const [chatHistory, setChatHistory] = useState<ChatMsg[]>([
    { role: "assistant", text: "Hi! I'm your AI image editor. Tell me what you'd like to do — I'll ask if I need more details. Try: \"Add a title in red at the top\" or \"Make it dramatic and bright\"" }
  ]);
  const pendingEditRef = useRef<Record<string, unknown> | null>(null);

  const addChat = (role: "user" | "assistant", text: string) =>
    setChatHistory(prev => [...prev, { role, text }]);

  // ── Smart font size based on canvas width ──────────────────────────────────
  const getSmartFontSize = useCallback((requestedSize: number | null): number => {
    if (!sourceImgRef.current) return requestedSize ?? 36;
    const w = sourceImgRef.current.naturalWidth;
    const auto = Math.max(16, Math.min(Math.round(w * 0.04), 80));
    if (requestedSize) return Math.max(12, Math.min(requestedSize, Math.round(w * 0.08)));
    return auto;
  }, []);

  // ── Helper logic ────────────────────────────────────────────────────────────
  const updateAdjustment = (id: string, value: number) =>
    setAdjustments(prev=>prev.map(a=>a.id===id?{...a,value}:a));

  const toggleEnhancement = (id: string) => {
    const next=!enhancements.find(e=>e.id===id)?.enabled;
    setEnhancements(prev=>prev.map(e=>e.id===id?{...e,enabled:next}:e));
    if(id==="smartcrop"){if(next)setIsCropMode(true);else{setIsCropMode(false);setCropRect(null);}}
  };

  // ─── Check Client Connection on Load ────────────────────────────────────────
  useEffect(() => {
    const checkSupabaseConfig = async () => {
      const url = getEnv("VITE_SUPABASE_URL");
      const key = getEnv("VITE_SUPABASE_ANON_KEY");

      if (!url || !key) {
        setEnvWarning(
          "Supabase environment variables are missing! Make sure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your local .env file."
        );
        return;
      }

      if (url.endsWith("/")) {
        setEnvWarning(
          "Your VITE_SUPABASE_URL contains a trailing slash ('/'). This will cause 'Failed to fetch' storage errors! Remove the final slash."
        );
        return;
      }

      try {
        if (supabaseUrl && supabaseUrl !== "https://placeholder-url.supabase.co") {
          const { error } = await supabase.from("vault_entries").select("id").limit(1);
          if (error) {
            console.warn("Supabase database validation warning:", error.message);
            if (error.message.includes("Failed to fetch")) {
              setEnvWarning("Could not connect to Supabase backend ('Failed to fetch'). Check your network connection, CORS restrictions, or ad-blocker.");
            }
          }
        }
      } catch (e: any) {
        console.error("Supabase config check error", e);
      }
    };

    checkSupabaseConfig();
  }, []);

  // ─── renderToCanvas ─────────────────────────────────────────────────────────
  const renderToCanvas = useCallback((src: HTMLImageElement): string => {
    const isOn = (id: string) => enhancements.find(e=>e.id===id)?.enabled ?? false;
    const cr = (isOn("smartcrop") && cropRect) ? cropRect : {x:0,y:0,w:1,h:1};
    const srcX=Math.round(cr.x*src.naturalWidth); const srcY=Math.round(cr.y*src.naturalHeight);
    const srcW=Math.round(cr.w*src.naturalWidth); const srcH=Math.round(cr.h*src.naturalHeight);
    const angleRad=isOn("rotation")?(rotationAngle*Math.PI)/180:0;
    const sin=Math.abs(Math.sin(angleRad)); const cos=Math.abs(Math.cos(angleRad));
    const canvasW=isOn("rotation")?Math.floor(srcW*cos+srcH*sin):srcW;
    const canvasH=isOn("rotation")?Math.floor(srcW*sin+srcH*cos):srcH;
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,canvasW); canvas.height=Math.max(1,canvasH);
    const ctx=canvas.getContext("2d")!;
    let filter=buildFilterString(adjustments);
    if(isOn("autofilter")) filter+=" "+getAutoFilterString(autoFilterPreset);
    ctx.filter=filter;
    if(isOn("rotation")&&angleRad!==0){ctx.save();ctx.translate(canvasW/2,canvasH/2);ctx.rotate(angleRad);ctx.drawImage(src,srcX,srcY,srcW,srcH,-srcW/2,-srcH/2,srcW,srcH);ctx.restore();}
    else ctx.drawImage(src,srcX,srcY,srcW,srcH,0,0,srcW,srcH);
    ctx.filter="none";
    if(isOn("bgremove")) applyProfessionalBgRemoval(ctx,canvasW,canvasH,bgTolerance,bgFeather,bgMode,bgReplColor,bgBlurAmt);
    if(isOn("textoverlay")&&overlayText.trim()){
      ctx.save();
      ctx.globalAlpha=overlayOpacity/100;
      if(isOn("rotation")&&angleRad!==0){
        ctx.translate(canvasW/2,canvasH/2);
        ctx.rotate(angleRad);
        const tx=(overlayPosX/100)*srcW - srcW/2;
        const ty=(overlayPosY/100)*srcH - srcH/2;
        ctx.font=`bold ${overlayFontSize}px 'Arial Black',Arial`;
        ctx.fillStyle=overlayColor; ctx.strokeStyle="rgba(0,0,0,0.6)";
        ctx.lineWidth=overlayFontSize/10; ctx.textAlign="center"; ctx.textBaseline="middle";
        ctx.strokeText(overlayText,tx,ty);
        ctx.fillText(overlayText,tx,ty);
      } else {
        ctx.font=`bold ${overlayFontSize}px 'Arial Black',Arial`;
        ctx.fillStyle=overlayColor; ctx.strokeStyle="rgba(0,0,0,0.6)";
        ctx.lineWidth=overlayFontSize/10; ctx.textAlign="center"; ctx.textBaseline="middle";
        ctx.strokeText(overlayText,(overlayPosX/100)*canvasW,(overlayPosY/100)*canvasH);
        ctx.fillText(overlayText,(overlayPosX/100)*canvasW,(overlayPosY/100)*canvasH);
      }
      ctx.restore();
    }
    return canvas.toDataURL("image/png",0.95);
  }, [
    adjustments,
    enhancements,
    cropRect,
    rotationAngle,
    autoFilterPreset,
    bgTolerance,
    bgFeather,
    bgMode,
    bgReplColor,
    bgBlurAmt,
    overlayText,
    overlayFontSize,
    overlayColor,
    overlayOpacity,
    overlayPosX,
    overlayPosY,
  ]);

  // ── Live preview ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!selectedImage) return;
    const run=()=>{if(!sourceImgRef.current)return;setLivePreviewData(renderToCanvas(sourceImgRef.current));setEnhancedImageData(null);};
    if(sourceImgRef.current){run();}
    else{const img=new Image();img.crossOrigin="anonymous";img.src=selectedImage;img.onload=()=>{sourceImgRef.current=img;run();};}
  }, [selectedImage,renderToCanvas]);

  // ── handleAiCommand ────────────────────────────────────────────────────────
  const handleAiCommand = useCallback(async () => {
    if (!aiPrompt.trim() || !selectedImage) return;
    const userText = aiPrompt.trim();
    setAiPrompt("");
    addChat("user", userText);
    setIsAiThinking(true);
    setAiError(null);

    try {
      const parseResponse = await callGroq(`
You are a professional image editing assistant. Parse the user's request and extract ALL editing parameters.

User request: "${userText}"
Image dimensions: ${sourceImgRef.current ? `${sourceImgRef.current.naturalWidth}x${sourceImgRef.current.naturalHeight}px` : "unknown"}
Current state: brightness=${adjustments.find(a=>a.id==="brightness")?.value??0}, rotation=${rotationAngle}deg

STRICT EXTRACTION RULES — follow exactly:
1. TEXT OVERLAY: Only set "text" field when user wants words/letters stamped ON the image (title, caption, label, headline). Extract ONLY the actual display text — NOT descriptions of objects. "Add title This is a cat in red" → text="This is a cat". NEVER put object names like "a red rose" in the text field.
2. PHYSICAL OBJECTS: "add a rose", "add a flower", "add mountains", "add a [real world noun]" → genPrompt="red rose" (short description). Also extract "genPosition" = position hint string like "top right", "near ear", "bottom left", "center". This is DIFFERENT from text overlay. genPrompt is for AI image generation, text is for stamping words.
3. COLOR for text: Any color word → use it. red=#FF0000, pink=#FF69B4, blue=#0000FF, green=#008000, yellow=#FFD700, white=#FFFFFF, black=#000000, orange=#FFA500, purple=#800080, gold=#FFD700. Default: white=#FFFFFF.
4. POSITION — IMPORTANT for rotated images: positions are % of canvas. "top"→posY=12, "bottom"→posY=88, "center"→posY=50, "left"→posX=15, "right"→posX=82, "top right"→posX=78,posY=15, "top left"→posX=22,posY=15, "top center"→posX=50,posY=12. Default: posX=50,posY=50.
5. SIZE: number followed by "size"/"px"/"pt" → overlayFontSize=that number. "big"→60, "small"→24, default→null (auto-calculated from image width, will be ~5% of width).
6. ROTATION: number with "degree"/"°"/"rotate" → rotation=that number.
7. FILTER: "warm"→"warm", "dramatic"→"dramatic", "vivid"→"vivid", "cool"→"cool", "matte"→"matte".
9. CROP/ZOOM: "crop center"/"zoom in"/"zoom center" → cropX=0.15, cropY=0.15, cropW=0.70, cropH=0.70. "crop top"→cropY=0, cropX=0.1, cropW=0.8, cropH=0.5. "crop bottom"→cropY=0.5, cropX=0.1, cropW=0.8, cropH=0.5. "crop left"→cropX=0, cropY=0.1, cropW=0.5, cropH=0.8. "crop right"→cropX=0.5, cropY=0.1, cropW=0.5, cropH=0.8. "zoom in more"→cropX=0.25,cropY=0.25,cropW=0.5,cropH=0.5.

ONLY ask ONE clarifying question if request has ZERO extractable information (e.g. just "edit it"). Otherwise always extract and apply — NEVER ask unnecessary questions.

Respond ONLY with raw JSON (no markdown, no explanation):
{
  "needsClarification": false,
  "clarifyQuestion": null,
  "brightness": null, "contrast": null, "saturation": null, "sharpness": null,
  "rotation": null, "bgMode": null, "autoFilter": null,
  "text": null, "overlayColor": null, "overlayPosX": null, "overlayPosY": null,
  "overlayFontSize": null, "genPrompt": null, "genPosition": null,
  "cropX": null, "cropY": null, "cropW": null, "cropH": null
}`);

      const cleaned = parseResponse.replace(/```[\w]*\n?/g,"").replace(/```/g,"").trim();
      let aiData: Record<string, unknown>;
      try { aiData = JSON.parse(cleaned); }
      catch { throw new Error(`Could not parse AI response: ${cleaned.slice(0,100)}`); }

      if (aiData.needsClarification && aiData.clarifyQuestion) {
        pendingEditRef.current = aiData;
        addChat("assistant", String(aiData.clarifyQuestion));
        return;
      }

      const finalData = pendingEditRef.current
        ? { ...pendingEditRef.current, ...aiData, needsClarification: false }
        : aiData;
      pendingEditRef.current = null;

      const adjMap: Record<string,string> = { brightness:"brightness", contrast:"contrast", saturation:"saturation", sharpness:"sharpness" };
      for (const [k, id] of Object.entries(adjMap)) {
        if (finalData[k] != null) updateAdjustment(id, finalData[k] as number);
      }
      if (finalData.autoFilter != null) {
        setAutoFilterPreset(finalData.autoFilter as AutoFilterPreset);
        setEnhancements(prev => prev.map(e => e.id==="autofilter"?{...e,enabled:true}:e));
      }
      if (finalData.rotation != null) {
        setRotationAngle(finalData.rotation as number);
        setEnhancements(prev => prev.map(e => e.id==="rotation"?{...e,enabled:true}:e));
      }
      if (finalData.bgMode != null) {
        setBgMode(finalData.bgMode as BgMode);
        setEnhancements(prev => prev.map(e => e.id==="bgremove"?{...e,enabled:true}:e));
      }

      if (finalData.cropX != null && finalData.cropW != null) {
        const newCrop: CropRect = {
          x: finalData.cropX as number,
          y: finalData.cropY as number ?? 0,
          w: finalData.cropW as number,
          h: finalData.cropH as number ?? finalData.cropW as number,
        };
        setCropRect(newCrop);
        setEnhancements(prev => prev.map(e => e.id==="smartcrop"?{...e,enabled:true}:e));
      }
      if (finalData.text != null) {
        const txt = String(finalData.text).trim();
        if (txt) {
          setOverlayText(txt);
          if (finalData.overlayColor) setOverlayColor(String(finalData.overlayColor));
          if (finalData.overlayPosX != null) setOverlayPosX(finalData.overlayPosX as number);
          if (finalData.overlayPosY != null) setOverlayPosY(finalData.overlayPosY as number);
          setOverlayFontSize(getSmartFontSize(finalData.overlayFontSize as number | null));
          setEnhancements(prev => prev.map(e => e.id==="textoverlay"?{...e,enabled:true}:e));
        }
      }
      if (finalData.genPrompt) {
        setIsUploading(true);
        addChat("assistant", `🎨 Generating "${finalData.genPrompt}" for free via Pollinations AI… (takes ~10s)`);
        try {
          const currentDataUrl = sourceImgRef.current
            ? renderToCanvas(sourceImgRef.current)
            : selectedImage!;

          const positionHint = String(finalData.genPosition ?? "center");
          const resultDataUrl = await compositePollinationsObject(
            currentDataUrl,
            String(finalData.genPrompt),
            positionHint
          );

          setLivePreviewData(resultDataUrl);
          addChat("assistant", `✅ Done! Added "${finalData.genPrompt}" to your image at ${positionHint}. Use Finalize to save it!`);
        } catch (upErr) {
          const m = upErr instanceof Error ? upErr.message : String(upErr);
          addChat("assistant", `❌ Generation failed: ${m}. Try again or check your internet connection.`);
        } finally { setIsUploading(false); }
        return;
      }

      const done: string[] = [];
      if (finalData.brightness != null) done.push(`brightness → ${finalData.brightness}`);
      if (finalData.contrast != null)   done.push(`contrast → ${finalData.contrast}`);
      if (finalData.saturation != null) done.push(`saturation → ${finalData.saturation}`);
      if (finalData.rotation != null)   done.push(`rotated ${finalData.rotation}°`);
      if (finalData.autoFilter)         done.push(`filter: ${finalData.autoFilter}`);
      if (finalData.bgMode)             done.push(`background: ${finalData.bgMode}`);
      if (finalData.text)               done.push(`text: "${finalData.text}"`);
      if (finalData.cropX != null)      done.push(`cropped/zoomed`);
      addChat("assistant", done.length > 0 ? `✅ Applied: ${done.join(", ")}` : "✅ Done! Check the preview.");

      if (sourceImgRef.current) {
        const src = sourceImgRef.current;

        const newAdjustments = adjustments.map(a => {
          const val = (finalData as Record<string,unknown>)[a.id];
          return val != null ? { ...a, value: val as number } : a;
        });

        const justEnabled = new Set<string>();
        if (finalData.autoFilter) justEnabled.add("autofilter");
        if (finalData.rotation != null) justEnabled.add("rotation");
        if (finalData.bgMode != null) justEnabled.add("bgremove");
        if (finalData.text != null) justEnabled.add("textoverlay");
        if (finalData.cropX != null) justEnabled.add("smartcrop");
        const newEnhancements = enhancements.map(e =>
          justEnabled.has(e.id) ? { ...e, enabled: true } : e
        );

        const newCropRect = finalData.cropX != null ? {
          x: finalData.cropX as number,
          y: (finalData.cropY ?? 0) as number,
          w: finalData.cropW as number,
          h: (finalData.cropH ?? finalData.cropW) as number,
        } : cropRect;

        const newOverlayText  = finalData.text     != null ? String(finalData.text).trim()           : overlayText;
        const newOverlayColor = finalData.overlayColor     ? String(finalData.overlayColor)           : overlayColor;
        const newOverlayPosX  = finalData.overlayPosX != null ? finalData.overlayPosX as number      : overlayPosX;
        const newOverlayPosY  = finalData.overlayPosY != null ? finalData.overlayPosY as number      : overlayPosY;
        const newFontSize = (() => {
          const w = src.naturalWidth;
          const req = finalData.overlayFontSize as number | null;
          if (req) return Math.max(12, Math.min(req, Math.round(w * 0.08)));
          return Math.max(16, Math.min(Math.round(w * 0.04), 80));
        })();
        const newRotation     = finalData.rotation != null ? finalData.rotation as number             : rotationAngle;
        const newAutoFilter   = finalData.autoFilter != null ? finalData.autoFilter as AutoFilterPreset : autoFilterPreset;
        const newBgMode       = finalData.bgMode    != null ? finalData.bgMode as BgMode              : bgMode;

        const isOn = (id: string) => newEnhancements.find(e => e.id === id)?.enabled ?? false;
        const cr = (isOn("smartcrop") && newCropRect) ? newCropRect : {x:0,y:0,w:1,h:1};
        const srcX=Math.round(cr.x*src.naturalWidth); const srcY=Math.round(cr.y*src.naturalHeight);
        const srcW=Math.round(cr.w*src.naturalWidth); const srcH=Math.round(cr.h*src.naturalHeight);
        const angleRad = isOn("rotation") ? (newRotation*Math.PI)/180 : 0;
        const sin=Math.abs(Math.sin(angleRad)); const cos=Math.abs(Math.cos(angleRad));
        const canvasW = isOn("rotation") ? Math.floor(srcW*cos+srcH*sin) : srcW;
        const canvasH = isOn("rotation") ? Math.floor(srcW*sin+srcH*cos) : srcH;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1,canvasW); canvas.height = Math.max(1,canvasH);
        const ctx = canvas.getContext("2d")!;
        let filter = buildFilterString(newAdjustments);
        if (isOn("autofilter")) filter += " " + getAutoFilterString(newAutoFilter);
        ctx.filter = filter;
        if (isOn("rotation") && angleRad !== 0) {
          ctx.save(); ctx.translate(canvasW/2,canvasH/2); ctx.rotate(angleRad);
          ctx.drawImage(src,srcX,srcY,srcW,srcH,-srcW/2,-srcH/2,srcW,srcH); ctx.restore();
        } else {
          ctx.drawImage(src,srcX,srcY,srcW,srcH,0,0,srcW,srcH);
        }
        ctx.filter = "none";
        if (isOn("bgremove")) applyProfessionalBgRemoval(ctx,canvasW,canvasH,bgTolerance,bgFeather,newBgMode,bgReplColor,bgBlurAmt);
        if (isOn("textoverlay") && newOverlayText.trim()) {
          ctx.save(); ctx.globalAlpha = overlayOpacity/100;
          if (isOn("rotation") && angleRad !== 0) {
            ctx.translate(canvasW/2, canvasH/2);
            ctx.rotate(angleRad);
            const tx = (newOverlayPosX/100)*srcW - srcW/2;
            const ty = (newOverlayPosY/100)*srcH - srcH/2;
            ctx.font = `bold ${newFontSize}px 'Arial Black',Arial`;
            ctx.fillStyle = newOverlayColor; ctx.strokeStyle = "rgba(0,0,0,0.6)";
            ctx.lineWidth = newFontSize/10; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.strokeText(newOverlayText, tx, ty);
            ctx.fillText(newOverlayText, tx, ty);
          } else {
            ctx.font = `bold ${newFontSize}px 'Arial Black',Arial`;
            ctx.fillStyle = newOverlayColor; ctx.strokeStyle = "rgba(0,0,0,0.6)";
            ctx.lineWidth = newFontSize/10; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.strokeText(newOverlayText,(newOverlayPosX/100)*canvasW,(newOverlayPosY/100)*canvasH);
            ctx.fillText(newOverlayText,(newOverlayPosX/100)*canvasW,(newOverlayPosY/100)*canvasH);
          }
          ctx.restore();
        }
        setLivePreviewData(canvas.toDataURL("image/png", 0.95));
      }

    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      setAiError(`AI error: ${msg}`);
      addChat("assistant", `❌ Something went wrong: ${msg}`);
    } finally {
      setIsAiThinking(false);
    }
  }, [aiPrompt, selectedImage, rotationAngle, adjustments, renderToCanvas, getSmartFontSize]);

  // ── Load vault on mount ───────────────────────────────────────────────────
  useEffect(() => {
    const loadVault = async () => {
      try {
        if (supabaseUrl && supabaseUrl !== "https://placeholder-url.supabase.co") {
          const { data: rows, error } = await supabase
            .from("vault_entries")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(50);

          if (error) { console.error("Vault load error:", error.message); return; }
          if (!rows?.length) return;

          setVault(rows.map(r => ({
            id:          r.id,
            dataUrl:     r.public_url,
            label:       r.label,
            timestamp:   new Date(r.created_at).getTime(),
            format:      r.format as "png" | "jpg",
            storagePath: r.storage_path,
          })));
        }
      } catch (e) {
        console.error("loadVault exception:", e);
      }
    };
    loadVault();
  }, []);

  // ── handleFinalize ────────────────────────────────────────────────────────
  const handleFinalize = async () => {
    if (!selectedImage || !sourceImgRef.current) return;

    setSaveError(null);
    setIsProcessing(true);

    try {
      const dataUrl   = renderToCanvas(sourceImgRef.current);
      const ext       = exportFormat === "image/png" ? "png" : "jpg";
      const mimeType = exportFormat === "image/png" ? "image/png" : "image/jpeg";
      const label    = editLabel.trim() || `Edit ${vault.length + 1}`;
      const ts       = Date.now();
      const storagePath = `public/${ts}.${ext}`;

      const blobRes = await fetch(dataUrl);
      const blob = await blobRes.blob();

      // Attempt Storage upload
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from("vault-images")
        .upload(storagePath, blob, {
          contentType: mimeType
        });

      if (uploadErr) {
        setSaveError(`Upload failed: ${uploadErr.message || uploadErr}. Verify that the bucket name is exactly 'vault-images' and your Storage bucket policies allow anon upload.`);
        return;
      }

      // Generate Public URL
      const { data: urlData } = supabase.storage
        .from("vault-images")
        .getPublicUrl(uploadData.path);
      const publicUrl = urlData.publicUrl;

      // Write metadata to public table
      const { data: vaultRow, error: vaultErr } = await supabase
        .from("vault_entries")
        .insert({
          label,
          format:       ext,
          storage_path: uploadData.path,
          public_url:   publicUrl,
        })
        .select()
        .single();

      if (vaultErr) {
        setSaveError(`Metadata save failed in Database: ${vaultErr.message || vaultErr}. Ensure RLS is disabled or standard write policies are configured.`);
        return;
      }

      const entry: VaultEntry = {
        id:          vaultRow.id,
        dataUrl:     publicUrl,
        label:       vaultRow.label,
        timestamp:   new Date(vaultRow.created_at).getTime(),
        format:      ext as "png" | "jpg",
        storagePath: uploadData.path,
      };

      setEnhancedImageData(dataUrl);
      setVault(prev => [entry, ...prev]);
      setVaultOpen(true);

    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : "Unknown error during save");
    } finally {
      setIsProcessing(false);
    }
  };

  // ── resetAll ──────────────────────────────────────────────────────────────
  const resetAll = () => {
    setAdjustments(prev=>prev.map(a=>({...a,value:0})));
    setEnhancements(prev=>prev.map(e=>({...e,enabled:false})));
    setBgTolerance(35);setBgFeather(8);setBgMode("remove");
    setBgReplColor("#ffffff");setBgBlurAmt(12);
    setOverlayText("BREAKING NEWS");setOverlayFontSize(48);
    setOverlayColor("#ffffff");setOverlayOpacity(90);
    setOverlayPosX(50);setOverlayPosY(90);
    setRotationAngle(0);setAutoFilterPreset("vivid");
    setCropRect(null);setIsCropMode(false);
    setEnhancedImageData(null);setLivePreviewData(null);setSaveError(null);
    setAiError(null);
  };

  // ── handleExport ──────────────────────────────────────────────────────────
  const handleExport = (entry?: VaultEntry) => {
    const dataUrl=entry?.dataUrl??(sourceImgRef.current?(enhancedImageData??renderToCanvas(sourceImgRef.current)):null);
    if(!dataUrl)return;
    const ext=entry?.format??(exportFormat==="image/png"?"png":"jpg");
    const name=entry?`${entry.label.replace(/\s+/g,"-")}-${entry.id}.${ext}`:`newsforge-edit-${Date.now()}.${ext}`;
    const link=document.createElement("a"); link.download=name; link.href=dataUrl; link.click();
  };

  // ── handleDelete ──────────────────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    const entry=vault.find(e=>e.id===id);
    setVault(prev=>prev.filter(e=>e.id!==id));
    if (!entry) return;
    await supabase.from("vault_entries").delete().eq("id",id);
    if (entry.storagePath) await supabase.storage.from("vault-images").remove([entry.storagePath]);
  };

  // ── handleImageLoad ───────────────────────────────────────────────────────
  const handleImageLoad = (file: File) => {
    sourceImgRef.current=null; setCropRect(null); setIsCropMode(false);
    cloudinaryPublicIdRef.current = null;
    setSelectedImage(URL.createObjectURL(file));
    setEnhancedImageData(null); setLivePreviewData(null);
    setEditLabel(`Edit ${vault.length+1}`); setSaveError(null);
    setAiError(null);
  };

  const handleCropConfirm = (rect: CropRect) => {
    setCropRect(rect.w>=0.01&&rect.h>=0.01?rect:null); setIsCropMode(false);
  };

  const previewSrc = enhancedImageData ?? livePreviewData ?? selectedImage;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Image Enhancer" subtitle="AI-powered photo editing for news photography" />
      <div className="p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ── LEFT PREVIEW ────────────────────────────────────────────── */}
          <div className="lg:col-span-2 space-y-4">

            {/* Config warning message box */}
            {envWarning && (
              <div className="flex items-start gap-3 px-4 py-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-sm text-amber-500">
                <HelpCircle className="w-4 h-4 mt-0.5 shrink-0"/>
                <div className="flex-1">
                  <span className="font-semibold">Configuration Alert:</span> {envWarning}
                </div>
                <button onClick={()=>setEnvWarning(null)}><X className="w-4 h-4"/></button>
              </div>
            )}

            {saveError && (
              <div className="flex items-start gap-3 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-500">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0"/>
                <div className="flex-1">
                  <span className="font-semibold">Save Action Failed:</span> {saveError}
                  <div className="mt-2 text-xs text-red-400 font-mono">
                    💡 Troubleshooting steps: 
                    <ul className="list-disc ml-4 mt-1 space-y-0.5">
                      <li>Disable active adblock extensions (e.g. Brave shields, uBlock) blocking the fetch requests.</li>
                      <li>Double check that Row Level Security (RLS) is disabled for public tables or matching policies are created.</li>
                    </ul>
                  </div>
                </div>
                <button onClick={()=>setSaveError(null)}><X className="w-4 h-4"/></button>
              </div>
            )}

            <Card className="glass-card p-6 border-primary/20">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-semibold text-foreground text-sm tracking-wide">Image Preview</h2>
                <div className="flex items-center gap-3">
                  {isCropMode && <Badge className="bg-primary/10 text-primary border border-primary/30 animate-pulse">Crop Mode</Badge>}
                  <div className="flex items-center gap-2 px-3 py-1 bg-muted rounded-full border">
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Comparison</span>
                    <Switch checked={showComparison} onCheckedChange={setShowComparison}/>
                  </div>
                </div>
              </div>

              {selectedImage ? (
                <div className="relative aspect-video bg-card rounded-xl overflow-hidden shadow-2xl border">
                  <img ref={imagePreviewRef} src={isCropMode?selectedImage:(previewSrc??selectedImage)} alt="Preview"
                    className="w-full h-full object-contain transition-all duration-300 ease-in-out"
                    style={{userSelect:"none",pointerEvents:isCropMode?"none":"auto"}}/>
                  {isCropMode && <CropOverlay committed={cropRect} onConfirm={handleCropConfirm} onCancel={()=>setIsCropMode(false)} imgEl={imagePreviewRef.current}/>}
                  {!isCropMode && showComparison && (
                    <div className="absolute inset-0 flex pointer-events-none">
                      <div className="w-1/2 overflow-hidden border-r-2 border-primary shadow-[10px_0_15px_-5px_rgba(0,0,0,0.3)] bg-background">
                        <img src={selectedImage} alt="Before" className="w-[200%] h-full object-contain max-w-none"/>
                        <Badge className="absolute top-4 left-4 bg-black/60 backdrop-blur-md border-white/20">Original</Badge>
                      </div>
                      <Badge className="absolute top-4 right-4 bg-primary shadow-lg animate-pulse">Enhanced</Badge>
                    </div>
                  )}
                  {isProcessing && (
                    <div className="absolute inset-0 bg-background/60 backdrop-blur-sm flex items-center justify-center z-50">
                      <div className="bg-card p-6 rounded-2xl shadow-2xl border flex flex-col items-center">
                        <div className="relative">
                          <RefreshCw className="w-12 h-12 text-primary animate-spin"/>
                          <Wand2 className="w-6 h-6 text-primary absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse"/>
                        </div>
                        <p className="text-lg font-semibold mt-4">Finalizing Output...</p>
                        <p className="text-xs text-muted-foreground uppercase tracking-widest mt-1">Uploading to Supabase</p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <label className="aspect-video bg-muted/30 rounded-xl border-2 border-dashed border-border hover:border-primary/50 hover:bg-primary/5 transition-all flex flex-col items-center justify-center cursor-pointer group">
                  <input type="file" accept="image/*" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f)handleImageLoad(f);}}/>
                  <div className="p-4 bg-card rounded-full shadow-sm group-hover:scale-110 transition-transform"><Upload className="w-10 h-10 text-primary"/></div>
                  <p className="mt-4 font-medium">Drop image here or click to browse</p>
                  <p className="text-xs text-muted-foreground mt-1">Supports RAW, JPEG, PNG (Max 50MB)</p>
                </label>
              )}
            </Card>

            {/* Action bar */}
            <div className="flex gap-3 items-center">
              <Button onClick={handleFinalize} disabled={!selectedImage||isProcessing} className="h-11 px-8 bg-primary">
                <Zap className="w-4 h-4 mr-2 fill-white"/>{isProcessing?"Saving…":"Finalize Full-Res"}
              </Button>
              <Button variant="secondary" className="h-11" disabled={!selectedImage} onClick={()=>setShowComparison(!showComparison)}>
                <Columns className="w-4 h-4 mr-2"/> View Split
              </Button>
              <div className="flex-1"/>
              <Button variant="ghost" onClick={resetAll} className="h-11 text-muted-foreground hover:text-destructive">
                <RotateCcw className="w-4 h-4 mr-2"/> Reset
              </Button>
              <div className="flex bg-muted rounded-lg p-1 border">
                <Button variant={exportFormat==="image/png"?"secondary":"ghost"} size="sm" className="h-9 px-4" onClick={()=>setExportFormat("image/png")}>PNG</Button>
                <Button variant={exportFormat==="image/jpeg"?"secondary":"ghost"} size="sm" className="h-9 px-4" onClick={()=>setExportFormat("image/jpeg")}>JPG</Button>
              </div>
              <Button variant="default" className="h-11 bg-foreground text-background" disabled={!selectedImage} onClick={()=>handleExport()}>
                <Download className="w-4 h-4 mr-2"/> Export
              </Button>
            </div>

            {/* Vault */}
            <Card className="border-border/60 overflow-hidden">
              <button className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/40 transition-colors" onClick={()=>setVaultOpen(v=>!v)}>
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-primary/10 rounded-lg"><FolderOpen className="w-4 h-4 text-primary"/></div>
                  <div className="text-left">
                    <p className="text-sm font-semibold text-foreground">Finalized Images</p>
                    <p className="text-xs text-muted-foreground">{vault.length===0?"No images saved yet":`${vault.length} image${vault.length>1?"s":""} saved`}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {vault.length>0 && <Badge variant="secondary" className="font-mono text-xs">{vault.length}</Badge>}
                  <div className={`w-4 h-4 transition-transform ${vaultOpen?"rotate-180":""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg>
                  </div>
                </div>
              </button>
              {vaultOpen && (
                <div className="px-5 pb-5 border-t border-border/50">
                  <div className="flex items-center gap-2 py-3">
                    <span className="text-xs text-muted-foreground whitespace-nowrap">Save as:</span>
                    <input className="flex-1 text-xs bg-muted rounded-lg px-3 py-1.5 border border-border focus:outline-none" value={editLabel} onChange={e=>setEditLabel(e.target.value)}/>
                  </div>
                  <VaultPanel entries={vault} onDownload={handleExport} onDelete={handleDelete}/>
                </div>
              )}
            </Card>
          </div>

          {/* ── RIGHT SIDEBAR ────────────────────────────────────────────── */}
          <div className="space-y-4">
            <Tabs defaultValue="manual" className="w-full">
              <TabsList className="w-full grid grid-cols-2 p-1 bg-muted rounded-xl h-12">
                <TabsTrigger value="manual" className="rounded-lg font-medium"><SlidersHorizontal className="w-4 h-4 mr-2"/> Manual</TabsTrigger>
                <TabsTrigger value="smart" className="rounded-lg font-medium"><Sparkles className="w-4 h-4 mr-2"/> Smart AI</TabsTrigger>
              </TabsList>

              <TabsContent value="manual" className="mt-4 space-y-4 animate-in fade-in slide-in-from-right-4 duration-300">
                {adjustments.map(adj=>(
                  <div key={adj.id} className="p-4 bg-card rounded-xl border group hover:border-primary/30 transition-colors">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2"><adj.icon className="w-4 h-4 text-primary"/><span className="text-sm font-semibold">{adj.name}</span></div>
                      <Badge variant="outline" className="font-mono text-primary bg-primary/55">{adj.value>0?"+":""}{adj.value}</Badge>
                    </div>
                    <Slider value={[adj.value]} min={adj.min} max={adj.max} onValueChange={([v])=>updateAdjustment(adj.id,v)}/>
                  </div>
                ))}
              </TabsContent>

              {/* SMART AI CHATBOT TAB */}
              <TabsContent value="smart" className="mt-4 space-y-3 animate-in fade-in slide-in-from-right-4 duration-300">
                <Card className="p-0 border-primary/30 bg-primary/5 overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-primary/20 font-bold text-sm bg-primary/10">
                    <Bot className="w-4 h-4 text-primary" />
                    <span>AI Assistant</span>
                    <Badge variant="secondary" className="ml-auto text-[9px]">GROQ FREE</Badge>
                  </div>

                  {/* Chat history */}
                  <div className="flex flex-col gap-2 p-3 max-h-64 overflow-y-auto">
                    {chatHistory.map((msg, i) => (
                      <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs leading-relaxed ${
                          msg.role === "user"
                            ? "bg-primary text-white rounded-br-sm"
                            : "bg-card border border-border text-foreground rounded-bl-sm"
                        }`}>
                          {msg.text}
                        </div>
                      </div>
                    ))}
                    {isAiThinking && (
                      <div className="flex justify-start">
                        <div className="bg-card border border-border px-3 py-2 rounded-2xl rounded-bl-sm text-xs text-muted-foreground flex items-center gap-1.5">
                          <RefreshCw className="w-3 h-3 animate-spin text-primary"/>
                          Thinking…
                        </div>
                      </div>
                    )}
                    {isUploading && (
                      <div className="flex justify-start">
                        <div className="bg-amber-500/10 border border-amber-500/30 px-3 py-2 rounded-2xl rounded-bl-sm text-xs text-amber-400 flex items-center gap-1.5">
                          <RefreshCw className="w-3 h-3 animate-spin"/>
                          🎨 Generating via Pollinations AI…
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Error banner */}
                  {aiError && (
                    <div className="mx-3 mb-2 flex items-start gap-2 px-3 py-2 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-400">
                      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0"/>
                      <span className="flex-1">{aiError}</span>
                      <button onClick={()=>setAiError(null)}><X className="w-3 h-3"/></button>
                    </div>
                  )}

                  {/* Input area */}
                  <div className="p-3 border-t border-primary/20">
                    {!selectedImage && (
                      <p className="text-[11px] text-muted-foreground text-center mb-2">Upload an image first</p>
                    )}
                    <div className="relative">
                      <textarea
                        className="w-full min-h-[70px] bg-background border border-border rounded-xl p-3 pr-12 text-xs focus:ring-2 focus:ring-primary outline-none resize-none"
                        placeholder={`Type your edit request…\nExamples:\n• "Add title This is a cat in red at top"\n• "Make it dramatic and bright"\n• "Remove background"`}
                        value={aiPrompt}
                        onChange={e => setAiPrompt(e.target.value)}
                        onKeyDown={e => {
                          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                            e.preventDefault();
                            handleAiCommand();
                          }
                        }}
                      />
                      <Button
                        size="sm"
                        className="absolute bottom-2 right-2 rounded-full w-8 h-8 p-0"
                        onClick={handleAiCommand}
                        disabled={isAiThinking || isUploading || !selectedImage || !aiPrompt.trim()}
                      >
                        {isAiThinking || isUploading
                          ? <RefreshCw className="w-3.5 h-3.5 animate-spin"/>
                          : <Send className="w-3.5 h-3.5"/>}
                      </Button>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1.5 text-center">Ctrl+Enter to send</p>
                  </div>
                </Card>

                <div className="space-y-2">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase px-1">Active AI Layers</p>
                  {enhancements.filter(e => e.enabled).length === 0 && (
                    <p className="text-[11px] text-muted-foreground px-1">No active layers yet.</p>
                  )}
                  {enhancements.filter(e => e.enabled).map(e => (
                    <div key={e.id} className="flex items-center justify-between p-2 bg-card border rounded-lg text-xs">
                      <div className="flex items-center gap-2">
                        <e.icon className="w-3.5 h-3.5 text-primary" />
                        <span>{e.name}</span>
                      </div>
                      <X className="w-3 h-3 cursor-pointer hover:text-destructive" onClick={() => toggleEnhancement(e.id)} />
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>

            <Card className="p-5 border-primary/10 bg-gradient-to-br from-card to-muted/30 overflow-hidden relative">
              <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-full -mr-12 -mt-12 blur-2xl"/>
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2"><Layers className="w-3.5 h-3.5"/> Pipeline Status</h3>
              <div className="space-y-3">
                <div className="flex justify-between items-center"><span className="text-sm text-muted-foreground">AI Model</span><Badge variant="secondary" className="text-[10px] font-bold">GROQ LLAMA3 FREE</Badge></div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">Neural State</span>
                  <span className="text-sm font-medium flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${enhancedImageData?"bg-green-500 animate-pulse":livePreviewData?"bg-blue-400 animate-pulse":"bg-amber-500"}`}/>
                    {enhancedImageData?"Finalized":livePreviewData?"Live Preview":"Ready"}
                  </span>
                </div>
                <div className="flex justify-between items-center"><span className="text-sm text-muted-foreground">Vault</span><span className="text-sm font-medium">{vault.length} saved</span></div>
              </div>
            </Card>
          </div>

        </div>
      </div>
    </div>
  );
};

export default ImageEnhancer;