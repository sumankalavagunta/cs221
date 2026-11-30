import CourseMentor from "@/components/coursementor";
import { redirect } from 'next/navigation';

export default function Home() {
  if (process.env.COURSEMENTOR_BACKEND === 'vercel-blob') redirect('/student');
  return <CourseMentor />;
}
