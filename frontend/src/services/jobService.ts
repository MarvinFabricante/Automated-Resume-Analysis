import api from './api';

const jobService = {
  getAllJobs: () => api.get('/jobs'),

  getJobById: (jobId: string | number) =>
    api.get(`/jobs/${encodeURIComponent(String(jobId))}`),
};

export default jobService;
