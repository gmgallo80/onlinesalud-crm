import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider } from "../openai-provider";

afterEach(()=>vi.unstubAllGlobals());
describe("OpenAI transport", () => {
  it("uses completion token limit, no storage and no unsupported temperature for gpt-5", async () => {
    const fetchMock = vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:"Hola"}}],usage:{prompt_tokens:10,completion_tokens:5}})));
    vi.stubGlobal("fetch",fetchMock);
    const result = await new OpenAIProvider("test-key","gpt-5-nano").chat({messages:[{role:"user",content:"Hola"}]});
    const call = fetchMock.mock.calls[0] as unknown as [string,RequestInit];
    const body = JSON.parse(call[1].body as string);
    expect(body).toMatchObject({max_completion_tokens:2048,store:false});
    expect(body).not.toHaveProperty("temperature");
    expect(body).not.toHaveProperty("max_tokens");
    expect(result.usage).toEqual({promptTokens:10,completionTokens:5});
  });
  it("fails closed on HTTP and empty responses", async () => {
    vi.stubGlobal("fetch",vi.fn(async()=>new Response("private upstream info",{status:401})));
    await expect(new OpenAIProvider("key","gpt-5-nano").chat({messages:[]})).rejects.toMatchObject({code:"AUTH",httpStatus:401});
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[]}))));
    await expect(new OpenAIProvider("key","gpt-5-nano").chat({messages:[]})).rejects.toMatchObject({code:"EMPTY"});
  });
  it.each([
    [429,"insufficient_quota","QUOTA"], [429,"rate_limit_exceeded","RATE_LIMIT"],
    [403,"anything","PERMISSION"], [400,"anything","BAD_REQUEST"], [404,"model_not_found","MODEL_NOT_FOUND"],
  ])("classifies HTTP %s / %s without exposing provider text",async(status,code,expected)=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({error:{code,message:"SECRET_KEY_AND_CUSTOMER_DATA"}}),{status:Number(status)})));
    const error=await new OpenAIProvider("private-key","gpt-4o-mini").chat({messages:[]}).catch(e=>e);
    expect(error.code).toBe(expected);
    expect(String(error)).not.toContain("SECRET");
    expect(String(error)).not.toContain("private-key");
  });
  it("distinguishes timeout, refusal and truncation",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>{throw new DOMException("private","TimeoutError");}));
    await expect(new OpenAIProvider("key","gpt-4o-mini").chat({messages:[]})).rejects.toMatchObject({code:"TIMEOUT"});
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{refusal:"private refusal"}}]}))));
    await expect(new OpenAIProvider("key","gpt-4o-mini").chat({messages:[]})).rejects.toMatchObject({code:"REFUSAL"});
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:"partial"},finish_reason:"length"}]}))));
    await expect(new OpenAIProvider("key","gpt-4o-mini").chat({messages:[]})).rejects.toMatchObject({code:"TRUNCATED"});
  });
});
