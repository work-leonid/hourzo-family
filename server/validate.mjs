import { household } from "../shared/local.js";
import {validPatch as check} from "../shared/validation.js";
export const validPatch=(data,year,people=household)=>check(data,year,people);
