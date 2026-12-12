import { generateAssessment } from '../../server/assessment.js';
import { handler } from '../../server/http.js';
export default handler(generateAssessment);
