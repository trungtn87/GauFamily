import "./map-page.css";
import { useLoaderData } from "react-router-dom";
import type { Place } from "@/lib/family";
import {MemoryMap} from "@/components/memory-map";
export const metadata={title:"Bản đồ | Gia đình Gấu"};
export default function MapPage(){
  const pins=useLoaderData() as Place[];
  return <main className="wrap"><h1 className="wide-title">Bản đồ</h1><MemoryMap places={pins}/></main>
}
