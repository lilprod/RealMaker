import { serve } from "./host.ts";
import type { Endpoint } from "./rpc.ts";

serve(self as unknown as Endpoint);
