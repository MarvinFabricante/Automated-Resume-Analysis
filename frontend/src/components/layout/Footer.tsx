import React from 'react';
import { Mail, MapPin, Phone } from 'lucide-react';
import logo from '../../assets/logo.png';

const Footer: React.FC = () => {
  return (
    <footer className="bg-white border-t border-slate-200/80 pt-10 sm:pt-16 pb-8 mt-auto overflow-x-clip">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 md:px-10">
        <div className="flex flex-col md:flex-row justify-between items-center md:items-start gap-8 sm:gap-10 mb-10 sm:mb-12">
          
          {/* Brand Column */}
          <div className="flex flex-col items-center md:items-start max-w-sm">
            <div className="flex items-center gap-3 mb-4 sm:mb-5">
              <img 
                src={(logo as any)?.src || logo} 
                alt="Mariwasa Logo" 
                className="h-9 w-9 sm:h-10 sm:w-10 object-contain grayscale opacity-80 shrink-0" 
              />
              <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">Mariwasa</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 font-medium text-center md:text-left leading-relaxed">
              Pioneering excellence in ceramic manufacturing since 1966. Building a stronger foundation for the future, one tile at a time.
            </p>
          </div>

          {/* Links & Contact Columns (Visible on all viewports including mobile) */}
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-8 sm:gap-12 w-full md:w-auto text-center md:text-left">
            <div>
              <h4 className="text-slate-900 text-sm sm:text-base font-bold mb-2 tracking-tight">Careers Center</h4>
              <ul className="space-y-0.5 text-xs sm:text-sm text-slate-500 font-medium">
                <li><a href="/careerspage" className="inline-flex items-center min-h-[40px] px-1 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Open Positions</a></li>
                <li><a href="/aboutpage" className="inline-flex items-center min-h-[40px] px-1 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Life at Mariwasa</a></li>
                <li><a href="/careerspage" className="inline-flex items-center min-h-[40px] px-1 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Internship Programs</a></li>
                <li><a href="/login" className="inline-flex items-center min-h-[40px] px-1 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Applicant Sign In</a></li>
              </ul>
            </div>

            {/* Contact Column */}
            <div>
              <h4 className="text-slate-900 text-sm sm:text-base font-bold mb-2 tracking-tight">Contact HR</h4>
              <ul className="space-y-0.5 text-xs sm:text-sm text-slate-500 font-medium">
                <li className="flex items-center justify-center md:justify-start gap-2.5">
                  <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                  <a href="mailto:careers@mariwasa.com" className="inline-flex items-center min-h-[40px] hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation break-all">careers@mariwasa.com</a>
                </li>
                <li className="flex items-center justify-center md:justify-start gap-2.5 min-h-[40px]">
                  <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>(02) 8123-4567</span>
                </li>
                <li className="flex items-center justify-center md:justify-start gap-2.5 min-h-[40px]">
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Sto. Tomas, Batangas</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-6 sm:pt-8 border-t border-slate-100 flex flex-col md:flex-row justify-between items-center gap-3 sm:gap-4 text-center md:text-left">
          <p className="text-slate-400 text-[11px] font-semibold tracking-wider uppercase">
            © {new Date().getFullYear()} Mariwasa Siam Ceramics Inc.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[11px] text-slate-400 font-semibold tracking-wider uppercase">
            <a href="#" className="inline-flex items-center min-h-[40px] px-2 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Privacy Policy</a>
            <a href="#" className="inline-flex items-center min-h-[40px] px-2 hover:text-[#D60041] transition-colors cursor-pointer touch-manipulation">Terms of Use</a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
