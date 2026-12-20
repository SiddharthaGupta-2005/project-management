import { Router } from "express";
import { getYourWork, searchIssues } from "../controllers/search.controllers.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import { paginationQueryValidator } from "../validators/index.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/search")
  .get(paginationQueryValidator(), validate, searchIssues);

router.route("/your-work").get(getYourWork);

export default router;
