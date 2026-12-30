import React from "react"
import { Ticket, Package, Calendar, ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"

const plans = [
  {
    title: "Single Ride",
    description: "Perfect for occasional commuters. Pay as you go with fixed transparent pricing.",
    icon: <Ticket className="w-10 h-10 text-shuttle-dark" />,
    features: ["No surge pricing", "Assured seat", "Real-time tracking"],
    cta: "Book Now"
  },
  {
    title: "Ride Packs",
    description: "Bulk buy 5, 10 or 20 rides and save more on your daily office commute.",
    icon: <Package className="w-10 h-10 text-shuttle-dark" />,
    features: ["Discounted rates", "Long validity", "Priority booking"],
    cta: "View Packs"
  },
  {
    title: "Flexi Pass",
    description: "Ultimate freedom for regular travelers. Unlimited rides with a fixed monthly cost.",
    icon: <Calendar className="w-10 h-10 text-shuttle-dark" />,
    features: ["Unlimited rides", "Route flexibility", "Dedicated support"],
    cta: "Get Pass"
  }
]

export default function ServicePlans() {
  return (
    <section className="qs-section scroll-mt-20 bg-background">
      <div className="container mx-auto px-6">
        <div className="text-center mb-16">
          <h2 className="qs-h1 mb-4">Flexible Commute Plans</h2>
          <p className="qs-text-body max-w-lg mx-auto">Choose the plan that fits your schedule. No hidden costs, just seamless travel.</p>
          <div className="w-20 h-1.5 bg-shuttle-light mx-auto mt-6 rounded-full" />
        </div>

        <div className="grid md:grid-cols-3 gap-8">
          {plans.map((plan, idx) => (
            <div key={idx} className="qs-card group">
              <div className="w-20 h-20 bg-shuttle-light/20 rounded-[2rem] flex items-center justify-center mb-8 group-hover:scale-110 transition-transform duration-500">
                {plan.icon}
              </div>
              <h3 className="qs-h2 mb-4">{plan.title}</h3>
              <p className="qs-text-body mb-8 opacity-80">{plan.description}</p>
              
              <ul className="space-y-4 mb-10 flex-1">
                {plan.features.map((feature, fIdx) => (
                  <li key={fIdx} className="flex items-center gap-3 text-sm font-bold text-shuttle-dark/70">
                    <div className="w-1.5 h-1.5 rounded-full bg-shuttle-light" />
                    {feature}
                  </li>
                ))}
              </ul>

              <Button className="qs-btn-outline w-full group/btn">
                {plan.cta}
                <ArrowRight size={18} className="ml-2 group-hover/btn:translate-x-1 transition-transform" />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
