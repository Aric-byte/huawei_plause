import { Router } from 'express';

import { AppError } from '../domain/errors.js';
import type { AskService } from '../services/ask-service.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

const MIN_QUESTION_LENGTH = 2;
const MAX_QUESTION_LENGTH = 500;

export function createAskRouter(askService: AskService): Router {
    const router = Router();

    router.post(
        '/',
        asyncHandler(async (req, res) => {
            const body: unknown = req.body;
            if (typeof body !== 'object' || body === null) {
                throw AppError.validation('请求体必须为 JSON 对象');
            }
            const rawQuestion = (body as Record<string, unknown>).question;
            if (typeof rawQuestion !== 'string') {
                throw AppError.validation('question 必须为字符串');
            }
            const question = rawQuestion.trim();
            if (question.length < MIN_QUESTION_LENGTH || question.length > MAX_QUESTION_LENGTH) {
                throw AppError.validation(
                    `question 长度必须为 ${MIN_QUESTION_LENGTH}~${MAX_QUESTION_LENGTH} 个字符`,
                );
            }

            const answer = await askService.ask(question);
            sendOk(res, answer, '问答完成');
        }),
    );

    return router;
}