import { evaluateAssessment } from '../../server/assessment';
import { handler } from '../../server/http';
export default handler(evaluateAssessment);
