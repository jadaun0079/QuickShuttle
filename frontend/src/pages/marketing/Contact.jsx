import React, { useState } from "react"
import Navbar from "@/components/homepage/Navbar"
import Footer from "@/components/homepage/Footer"
import { Mail, Phone, MapPin, Send, Loader2, CheckCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { contactApi } from "@/lib/api"
import { toast } from "react-hot-toast"
import { useBusinessSettings } from "@/contexts/BusinessSettingsContext"
import { LEGAL_BUSINESS_DETAILS, phoneHref } from "@/constants/businessSettings"

export default function Contact() {
  const business = useBusinessSettings()
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    subject: "",
    message: "",
  })

  const handleInputChange = (field) => (e) => {
    setFormData((prev) => ({ ...prev, [field]: e.target.value }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const response = await contactApi.submitInquiry({ ...formData, source: "website" })
      if (response?.success) {
        setSubmitted(true)
        setFormData({
          name: "",
          email: "",
          phone: "",
          subject: "",
          message: "",
        })
      }
    } catch (error) {
      toast.error(error?.message || "Failed to send message. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-background font-sans selection:bg-[#addff1] selection:text-[#003152]">
      <Navbar />

      {/* Dark brand header */}
      <header className="bg-gradient-to-br from-[#001e35] via-[#003152] to-[#0c5a77] px-6 pb-11 pt-36 text-center sm:pb-12 sm:pt-40 md:pt-44">
        <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur-sm">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-shuttle-light" />
          We&apos;re Here to Help
        </span>
        <h1 className="mt-2 text-3xl font-extrabold text-white sm:text-4xl">Contact Us</h1>
        <p className="mt-3 text-sm text-white/60 sm:text-base">Have questions? Our support team is available {business.supportHours.toLowerCase()}.</p>
      </header>

      <main className="pb-20 pt-16">
        <div className="container mx-auto px-6">
          <div className="max-w-4xl mx-auto">

            <div className="grid md:grid-cols-2 gap-12">
              {/* Contact Info */}
              <div className="space-y-8">
                <div className="bg-[#003152]/5 p-8 rounded-3xl border border-[#addff1]/20">
                  <h2 className="text-2xl font-bold text-[#003152] mb-6">Get in Touch</h2>
                  <div className="space-y-6">
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 bg-[#addff1] rounded-2xl flex items-center justify-center shrink-0">
                        <Phone className="text-[#003152]" size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-[#003152] uppercase tracking-wider">Phone</p>
                        <a href={phoneHref(business.supportPhone)} className="text-lg font-medium text-slate-700 hover:text-shuttle-mid">{business.supportPhone}</a>
                        <p className="text-sm text-slate-500">{business.supportHours}</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 bg-[#addff1] rounded-2xl flex items-center justify-center shrink-0">
                        <Mail className="text-[#003152]" size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-[#003152] uppercase tracking-wider">Email</p>
                        <a href={`mailto:${business.supportEmail}`} className="break-all text-lg font-medium text-slate-700 hover:text-shuttle-mid">{business.supportEmail}</a>
                        <p className="text-sm text-slate-500">Fast response within 24h</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 bg-[#addff1] rounded-2xl flex items-center justify-center shrink-0">
                        <MapPin className="text-[#003152]" size={20} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-[#003152] uppercase tracking-wider">Registered Business Address</p>
                        <p className="text-lg font-medium text-slate-700">{LEGAL_BUSINESS_DETAILS.registeredTradeName}</p>
                        <p className="text-sm font-medium text-slate-600">
                          Proprietor: {LEGAL_BUSINESS_DETAILS.proprietorName}
                        </p>
                        <p className="text-sm font-semibold text-slate-600">
                          Constitution of Business: {LEGAL_BUSINESS_DETAILS.constitution}
                        </p>
                        <p className="text-sm text-slate-500">{LEGAL_BUSINESS_DETAILS.registeredAddress}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-[#003152] text-white p-8 rounded-3xl relative overflow-hidden">
                   <div className="relative z-10">
                        <h3 className="text-xl font-bold mb-2">Corporate Inquiries</h3>
                        <p className="text-slate-300 text-sm">For partnerships and fleet operations, contact {business.supportEmail} or call {business.supportPhone}.</p>
                   </div>
                   <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/5 rounded-full blur-2xl" />
                </div>
              </div>

              {/* Contact Form */}
              <div>
                {!submitted ? (
                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="name" className="text-[#003152] font-bold">Full Name</Label>
                        <Input
                          id="name"
                          placeholder="John Doe"
                          required
                          value={formData.name}
                          onChange={handleInputChange("name")}
                          className="h-12 rounded-xl focus:ring-[#003152]"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="email" className="text-[#003152] font-bold">Email Address</Label>
                        <Input
                          id="email"
                          type="email"
                          placeholder="john@example.com"
                          required
                          value={formData.email}
                          onChange={handleInputChange("email")}
                          className="h-12 rounded-xl focus:ring-[#003152]"
                        />
                      </div>
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="phone" className="text-[#003152] font-bold">Phone Number</Label>
                        <Input
                          id="phone"
                          type="tel"
                          placeholder="+91 9876543210"
                          required
                          value={formData.phone}
                          onChange={handleInputChange("phone")}
                          className="h-12 rounded-xl focus:ring-[#003152]"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="subject" className="text-[#003152] font-bold">Subject</Label>
                      <Input
                        id="subject"
                        placeholder="How can we help?"
                        required
                        value={formData.subject}
                        onChange={handleInputChange("subject")}
                        className="h-12 rounded-xl focus:ring-[#003152]"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="message" className="text-[#003152] font-bold">Message</Label>
                      <Textarea
                        id="message"
                        placeholder="Tell us about your issue or inquiry..."
                        className="min-h-[150px] rounded-xl focus:ring-[#003152]"
                        value={formData.message}
                        onChange={handleInputChange("message")}
                        required
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={loading}
                      className="w-full h-14 bg-[#003152] text-[#addff1] hover:bg-[#003152]/90 rounded-xl font-bold text-lg active:scale-95 transition-all shadow-xl shadow-[#003152]/10"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                          Sending Message...
                        </>
                      ) : (
                        <>
                          <Send size={20} className="mr-2" />
                          Send Message
                        </>
                      )}
                    </Button>
                  </form>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 bg-[#addff1]/10 rounded-3xl border border-[#addff1]/50 border-dashed animate-in zoom-in duration-500">
                    <CheckCircle size={60} className="text-[#003152] mb-6" />
                    <h2 className="text-3xl font-black text-[#003152] mb-4">Message Sent!</h2>
                    <p className="text-slate-600 mb-8">Thank you for reaching out. Our team will get back to you within 24 hours.</p>
                    <Button
                      onClick={() => setSubmitted(false)}
                      variant="outline"
                      className="rounded-xl border-[#003152] text-[#003152] hover:bg-[#003152] hover:text-[#addff1]"
                    >
                      Send Another Message
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  )
}
