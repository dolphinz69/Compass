const errors: Record<string, string> = {
  ai_unavailable: 'Gemini is unavailable. Check the local AI configuration or try a curated assessment.',
  demo_access_denied: 'A valid demo access token is required. Check the token provided by the demo organiser.',
  quota: 'Gemini reached its request quota. Wait at least a minute before trying again.',
  rate_limit: 'Compass is limiting requests. Wait a minute before trying again.',
  timeout: 'Gemini took too long to respond. Try again in a moment.',
  expired_assessment: 'This assessment has expired. Copy any answers you want to keep, then start a new assessment.',
  invalid_assessment: 'This assessment could not be verified. Copy your answers before starting again.',
  invalid_model_response: 'Gemini returned an incomplete assessment or review. Please try again.',
  insufficient_material: 'Gemini needs a more substantial or focused excerpt to build three questions.',
  content_blocked: 'Gemini could not process this material. Review the excerpt or choose curated practice.',
  invalid_input: 'Check the input limits and required fields, then try again.',
  service_unavailable: 'Gemini is temporarily unavailable. Try again in a moment.',
};
export async function assessmentRequest<T>(action: 'generate' | 'evaluate', data: unknown, accessToken: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/assessments/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(35_000),
    });
  } catch {
    throw new Error('Could not reach Compass. Check your connection and try again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(errors[result?.error] || 'The assessment service is unavailable. Try again or choose curated practice.');
  return result as T;
}

