import { describe, expect, it } from "vitest";
import { AIRequestError } from "@/integrations/ai/request-error";
import { previewFailure } from "../preview-diagnostics";

describe("safe preview diagnostics",()=>{
  it("distinguishes API quota and persistence errors",()=>{
    expect(previewFailure(new AIRequestError("QUOTA",429),"GENERATE_REPLY").code).toBe("OPENAI_QUOTA");
    expect(previewFailure(new Error("private SQL"),"SAVE_RESULT").code).toBe("AUDIT_WRITE_FAILED");
  });
  it("does not leak unexpected exceptions to the UI or logs",()=>{
    expect(JSON.stringify(previewFailure(new Error("SECRET_KEY_OR_CUSTOMER_TEXT"),"GENERATE_REPLY"))).not.toContain("SECRET");
  });
});
